#!/usr/bin/env python3
"""Happiest Todos helper, version 2. No scheduled or persistent jobs."""
import argparse
import contextlib
import datetime
import fcntl
import hashlib
import json
import os
import re
import select
import socket
import stat
import subprocess
import sys
import tempfile
from pathlib import Path

VERSION = 2
ROOT = Path.home() / ".local/share/happiest/todos"
LIMIT = 96 * 1024
SHORT_ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9_-]{0,47}\Z")
WATCH_ENTRY = re.compile(r"watch-[a-f0-9]{32}\.json\Z")
TMUX = [os.environ.get("HAPPIEST_TMUX", "tmux"), "-u", "-L", "happiest-prototype", "-f", "/dev/null"]
SGR = re.compile(r"\x1b\[[\d;]*m")
UPDATE = (
    "[Happiest Todos] Update the plan using the user's agreed priorities. The app's local date is {today}. "
    "Run $HOME/.local/bin/happiest-todos show --json, then happiest-todos help. "
    "Write version 2: use today's date and detailed items at the top level; put a detailed timeline for tomorrow "
    "and short dated summaries for other known dates through {last_day} in plans. "
    "Keep existing plans and stable item IDs unless the user changed them. Use separate IDs for recurring tasks. "
    "Leave unknown dates empty; do not invent plans. Preview with happiest-todos preview FILE --json. Save with happiest-todos write --base REVISION FILE using the revision from show. Merge after conflicts."
)
HELP = """Version 2 · Today, tomorrow and a rolling 14-day preview.
happiest-todos show [--json]
happiest-todos preview [-|FILE] [--json]  Inspect added, removed, rescheduled, edited and conflicting items.
happiest-todos write --base REVISION [-|FILE] [--json]  Use show.result.revision before replacing an existing plan.
happiest-todos merge --base REVISION --original FILE [-|PROPOSED] --json  Merge the old and proposed plans onto the latest plan. Resolve conflicts and review the returned content before write.
Preserve optional source on items linked to a Council resolution. A personal checkbox is not project verification.
happiest-todos done ID / undone ID    Update an item's completion state.
happiest-todos --version
Use --json with any command for one {ok,result} or {ok,error} object.

Write version 2 with the app's current local date (YYYY-MM-DD) and its detailed
timeline as the top-level date/items. Add other dates in plans (up to 14).
Each plans entry has a unique date, distinct from the top-level date, and
either a concise summary (up to 240 characters) or a nonempty items array.
Use items for tomorrow's timeline and summaries for other planned dates.
Use known dates in the next 14 days; omit dates without plans.
Summary, preface and afterword are optional on both levels. Preface/afterword
support plain text up to 4000 characters. The timeline items array is required
at the top level. Each date accepts at most 36 items. The document limit is 96 KiB.

Item fields: id, time, title, actions, and optional boundary (1200 chars).
IDs must be unique across the full plan (1–48 letters, digits, hyphens or
underscores, starting with a letter or digit). Keep the ID when moving or
editing a task. Give recurring tasks distinct IDs. Keep unchanged dates.
Time/title are limited to 48/160 characters. Use HH:MM-HH:MM for highlighting.
Actions: up to 12 per item, with text (320 chars), optional id and up to 4 refs.
Refs can use a session ID, exact session title, or tied:<group name or ID>[/role].
Dates route the display only. Happiest does not move, generate or delete plans.
Legacy version 1 writes update one day and preserve other preview dates.

Example:
{"version":2,"date":"2026-12-07","items":[{"id":"release","time":"14:00-15:30","title":"Prepare release","actions":[]}],"plans":[{"date":"2026-12-08","summary":"Review the release","items":[{"id":"review","time":"09:00-10:00","title":"Review","actions":[]}]},{"date":"2026-12-14","summary":"Plan the next release"}]}"""



class Invalid(ValueError):
    pass


def field_text(value, field, size, required=False, multiline=False):
    if not isinstance(value, str) or len(value) > size or (required and not value.strip()):
        raise Invalid(f"{field}: expected {'nonempty ' if required else ''}text (maximum {size} characters)")
    if any((ord(ch) < 32 and not (multiline and ch in "\n\r\t")) or ord(ch) == 127 or 0xD800 <= ord(ch) <= 0xDFFF for ch in value):
        raise Invalid(f"{field}: unexpected control or invalid Unicode character")
    return value


def id_value(value, field):
    if not isinstance(value, str) or not SHORT_ID.fullmatch(value):
        raise Invalid(f"{field}: expected a short ID using letters, digits, - or _")
    return value


def object_at(value, field, keys):
    if not isinstance(value, dict):
        raise Invalid(f"{field}: expected an object")
    unknown = set(value) - set(keys.split())
    if unknown:
        raise Invalid(f"{field}: unknown field {min(unknown)!r}")


def array_at(value, field, limit):
    if not isinstance(value, list) or len(value) > limit:
        raise Invalid(f"{field}: expected an array of at most {limit} entries")
    return value


def day_date(value, field):
    value = field_text(value, field, 10, required=True)
    try:
        if not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
            raise ValueError()
        return datetime.date.fromisoformat(value)
    except ValueError as error:
        raise Invalid(f"{field}: expected a real YYYY-MM-DD date") from error


def validate_day(day, prefix, seen, *, required_items, allow_summary):
    field = lambda name: prefix + name
    date = day_date(day.get("date"), field("date"))
    for name in ("preface", "afterword"):
        if name in day:
            field_text(day[name], field(name), 4000, multiline=True)
    if allow_summary and "summary" in day:
        field_text(day["summary"], field("summary"), 240, required=True)
    items = array_at(day.get("items", None if required_items else []), field("items"), 36)
    if not required_items and not items and not day.get("summary"):
        raise Invalid(f"{field('summary')}: add a summary or timeline items")
    for index, item in enumerate(items):
        name = field(f"items[{index}]")
        object_at(item, name, "id time title actions boundary source")
        if "source" in item:
            src=item["source"]
            fields="machine group roomId task host meeting version action representative"
            object_at(src,name+".source",fields)
            group_only = src.get("roomId") == "" and src.get("task") == ""
            for k in fields.split():
                if group_only and k in ("roomId", "task"):
                    continue
                if k=="version":
                    if type(src.get(k)) is not int or src[k]<1:
                        raise Invalid("Invalid resolution version")
                else:
                    field_text(src.get(k),name+".source."+k,160,required=True)
            if any(not re.fullmatch(r"[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}",src[k]) for k in ("group","host","meeting") + (() if group_only else ("roomId",))) or (not group_only and not re.fullmatch(r"T-[1-9][0-9]{0,3}",src["task"])):
                raise Invalid("Invalid Council reference")
        value = id_value(item.get("id"), name + ".id")
        if value in seen:
            raise Invalid(f"{name}.id: duplicate {value!r}")
        seen.add(value)
        field_text(item.get("time"), name + ".time", 48, required=True)
        field_text(item.get("title"), name + ".title", 160, required=True)
        if "boundary" in item:
            field_text(item["boundary"], name + ".boundary", 1200, multiline=True)
        action_ids = set()
        for i, action in enumerate(array_at(item.get("actions"), name + ".actions", 12)):
            part = f"{name}.actions[{i}]"
            object_at(action, part, "id text refs")
            field_text(action.get("text"), part + ".text", 320, required=True)
            if "id" in action:
                aid = id_value(action["id"], part + ".id")
                if aid in action_ids:
                    raise Invalid(f"{part}.id: duplicate {aid!r}")
                action_ids.add(aid)
            for j, ref in enumerate(array_at(action.get("refs", []), part + ".refs", 4)):
                field_text(ref, f"{part}.refs[{j}]", 160, required=True)
    return date


def validate(data):
    version = data.get("version") if isinstance(data, dict) else None
    if type(version) is not int or version not in (1, VERSION):
        raise Invalid("version: expected 1 or 2")
    object_at(data, "document", "version date preface items afterword" + (" summary plans" if version == VERSION else ""))
    ids = set()
    dates = {validate_day(data, "", ids, required_items=True, allow_summary=version == VERSION)}
    for index, plan in enumerate(array_at(data.get("plans", []), "plans", 14)):
        field = f"plans[{index}]"
        object_at(plan, field, "date summary preface items afterword")
        date = validate_day(plan, field + ".", ids, required_items=False, allow_summary=True)
        if date in dates:
            raise Invalid(f"{field}.date: duplicate {date}")
        dates.add(date)
    return data


def all_items(data):
    for day in [data, *data.get("plans", [])]:
        yield from day.get("items", [])


def directory():
    ROOT.mkdir(parents=True, exist_ok=True, mode=0o700)


def load(stream):
    raw = stream.read(LIMIT + 1)
    if len(raw) > LIMIT:
        raise Invalid("document: maximum size is 96 KiB")
    try:
        return json.loads(raw.decode("utf-8"))
    except (ValueError, RecursionError) as error:
        raise Invalid("document: invalid UTF-8 JSON") from error


def read(path, default):
    try:
        with path.open("rb") as stream:
            return load(stream)
    except FileNotFoundError:
        return default


def atomic(path, value):
    data = json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode()
    if len(data) > LIMIT:
        raise Invalid("document: maximum size is 96 KiB")
    with tempfile.NamedTemporaryFile(dir=path.parent, prefix=".happiest-", delete=False) as stream:
        name = stream.name
        try:
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
            updated_at = round(os.fstat(stream.fileno()).st_mtime * 1000)
            os.replace(name, path)
            return updated_at
        finally:
            with contextlib.suppress(FileNotFoundError):
                os.unlink(name)


@contextlib.contextmanager
def locked():
    directory()
    with (ROOT / ".lock").open("a") as stream:
        fcntl.flock(stream, fcntl.LOCK_EX)
        yield


def visible(data, done, updated_at):
    return {"content": data, "done": [item["id"] for item in all_items(data) if isinstance(done, dict) and done.get(item["id"]) is True],
            "updatedAt": updated_at,"revision":revision(data)}


def snapshot():
    path = ROOT / "todos.json"
    data = read(path, None)
    if data is None:
        return {"content": None, "done": [], "updatedAt": 0,"revision":revision(None)}
    return visible(validate(data), read(ROOT / "done.json", {}), round(path.stat().st_mtime * 1000))


def show():
    with locked():
        return snapshot()


def revision(data):
    # Version 2 describes the schema. Revision identifies the plan independently
    # of completion toggles in done.json and filesystem timestamp granularity.
    return hashlib.sha256(json.dumps(data, sort_keys=True, ensure_ascii=False,
                                      separators=(",", ":")).encode()).hexdigest()


def by_id(data):
    if not data:
        return {}
    return {item["id"]:dict(item,date=day["date"]) for day in [data,*data.get("plans",[])]
            for item in day.get("items",[])}


def interval(value):
    match = re.fullmatch(r"\s*([01]\d|2[0-3]):([0-5]\d)\s*[-–—]\s*([01]\d|2[0-4]):([0-5]\d)\s*",value)
    if match:
        h, m, end, n = map(int,match.groups())
        if 60*h+m < 60*end+n <= 1440:
            return (60*h+m,60*end+n)


def changes(old,new):
    a,b=by_id(old),by_id(new)
    result=dict(added=[],removed=[],rescheduled=[],edited=[],conflicts=[])
    for key in sorted(set(a) | set(b)):
        before,after=a.get(key),b.get(key)
        if before==after:
            continue
        if not before:
            result["added"].append(after)
        elif not after:
            result["removed"].append(before)
        else:
            moved=any(before[k]!=after[k] for k in ("date","time"))
            result["rescheduled" if moved else "edited"].append(dict(before=before,after=after))
    scheduled = []
    for key,item in b.items():
        window=interval(item["time"])
        if not window:
            continue
        for other,start,end in scheduled:
            prior=b[other]
            if (item["date"]==prior["date"] and start<window[1] and window[0]<end and
                    any(k not in a or any(a[k][f]!=b[k][f] for f in ("date","time")) for k in (key,other))):
                result["conflicts"].append(dict(kind="overlap",ids=[key,other]))
        scheduled.append((key,*window))
    return result


def merge(base,current,proposed):
    """Three-way merge whole items by stable id, and day text by field."""
    if current==base:
        return proposed,[]
    conflicts=[]
    def choose(kind,key,prev,now,idea):
        if idea==prev or now==idea:
            return now
        if now==prev:
            return idea
        conflicts.append(dict(kind=kind,id=key,current=now,proposed=idea))
        return now
    if not base or not current or base["date"]!=current["date"] or proposed["date"]!=base["date"]:
        return current,[dict(kind="date",current=current,proposed=proposed)]
    def metadata(plan):
        return {d["date"]:{k:v for k,v in d.items() if k not in ("items","plans","version","date")}
                for d in [plan,*plan.get("plans",[])]}
    am,bm,cm=map(metadata,(base,current,proposed))
    days={}
    for day in dict.fromkeys([*bm,*cm,*am]):
        old,latest,want=(d.get(day,{}) for d in (am,bm,cm))
        row=dict(date=day)
        for field in ("summary","preface","afterword"):
            chosen=choose("description",day+"/"+field,old.get(field),latest.get(field),want.get(field))
            if chosen is not None:
                row[field]=chosen
        days[day]=row
    a,b,c=map(by_id,(base,current,proposed))
    for key in dict.fromkeys([*b,*c,*a]):
        row=choose("item",key,a.get(key),b.get(key),c.get(key))
        if row:
            days[row["date"]].setdefault("items",[]).append({k:v for k,v in row.items() if k!="date"})
    first=days.pop(current["date"])
    first.setdefault("items",[])
    rest=[d for d in days.values() if d.get("items") or d.get("summary")]
    return validate(dict(first,version=2,plans=rest)),conflicts


class Stale(Invalid):
    def __init__(self,detail):
        super().__init__("Plan changed. Merge with the current revision and review before saving.")
        self.detail=detail


def transaction(data, base, *, preview=False, original=None, writer=None, require_base=True):
    validate(data)
    with locked():
        previous=snapshot()
        current=previous["content"]
        if data["version"] == 1 and current and current.get("plans"):
            retained = [plan for plan in current["plans"] if plan["date"] != data["date"]]
            data = validate({**data,"version":VERSION,"plans":retained})
        if len(json.dumps(data,ensure_ascii=False,separators=(",",":")).encode())>LIMIT:
            raise Invalid("document: maximum size is 96 KiB")
        stale=base != previous["revision"] if base is not None else bool(require_base and current is not None)
        conflicts=[]
        if original is not None:
            validate(original)
            if revision(original)!=base:
                raise Invalid("Original plan does not match the supplied revision.")
            data,conflicts=merge(original,current,data)
        diff=changes(current,data)
        diff["conflicts"].extend(conflicts)
        info=dict(revision=previous["revision"],diff=diff,stale=stale,content=data)
        if preview:
            if original is not None:
                info["current"] = current
            return info
        if current==data:
            return dict(previous,diff=diff,unchanged=True)
        if stale or conflicts:
            raise Stale({**info,"current":current})
        if writer:
            empty_writer(writer)
            if diff["conflicts"]:
                raise Invalid("Resolve conflicting times before saving the draft.")
        done=read(ROOT / "done.json",{})
        result=visible(data,done,atomic(ROOT/"todos.json",data))
    signal()
    return dict(result,diff=diff)


def write(data, base=None):
    return transaction(data,base)


def draft(session):
    raw=sys.stdin.buffer.read(2*LIMIT+4097)
    if len(raw)>2*LIMIT+4096:
        raise Invalid("Plan payload too large.")
    request=json.loads(raw)
    op=request["op"]
    if op not in ("preview","save","merge"):
        raise Invalid("Unknown draft operation.")
    if op=="save" and (request.get("confirmed") is not True or not request.get("base")):
        raise Invalid("Review and confirm the current plan first.")
    try:
        return transaction(request["proposed"],request.get("base"),preview=op!="save",
                           original=request["original"] if op=="merge" else None,writer=session)
    except Stale as error:
        return error.detail


def check(item_id, checked):
    id_value(item_id, "id")
    with locked():
        current = snapshot()
        content = current["content"]
        if not content or not any(item["id"] == item_id for item in all_items(content)):
            raise Invalid(f"id: {item_id!r} is not a current item")
        saved = read(ROOT / "done.json", {})
        saved = {key: True for key, flag in saved.items() if flag is True and SHORT_ID.fullmatch(key)} if isinstance(saved, dict) else {}
        if checked:
            saved[item_id] = True
        else:
            saved.pop(item_id, None)
        # Existing IDs remain checked across rewrites. Bound stale history.
        atomic(ROOT / "done.json", dict(list(saved.items())[-1000:]))
        result = visible(content, saved, current["updatedAt"])
    signal()
    return result


def signal():
    # Each opted-in SSH session registers its own local datagram address.
    # A dropped SSH channel closes stdin and unregisters the listener.
    with socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM) as notifier:
        notifier.setblocking(False)
        for path in ROOT.glob("watch-*.json"):
            if not WATCH_ENTRY.fullmatch(path.name):
                continue
            try:
                address = read(path, "")
                if not isinstance(address, str) or not re.fullmatch(r"/tmp/happiest-todos-[a-z0-9_]+/event", address):
                    continue
                info = os.lstat(address)
                if info.st_uid == os.getuid() and stat.S_ISSOCK(info.st_mode):
                    notifier.sendto(b"changed", address)
            except (FileNotFoundError, ConnectionRefusedError):
                with contextlib.suppress(OSError):
                    path.unlink()
            except (OSError, Invalid):
                continue


def watch():
    directory()
    import uuid
    with tempfile.TemporaryDirectory(prefix="happiest-todos-", dir="/tmp") as path:
        with socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM) as listener:
            address = str(Path(path) / "event")
            listener.bind(address)
            record = ROOT / f"watch-{uuid.uuid4().hex}.json"
            atomic(record, address)
            try:
                while True:
                    print(json.dumps(show(), ensure_ascii=False, separators=(",", ":")), flush=True)
                    ready, _, _ = select.select([listener, sys.stdin], [], [])
                    if sys.stdin in ready and not os.read(sys.stdin.fileno(), 1):
                        return
                    listener.setblocking(False)
                    try:
                        while listener.recv(64):
                            pass
                    except BlockingIOError:
                        pass
                    finally:
                        listener.setblocking(True)
            finally:
                with contextlib.suppress(FileNotFoundError):
                    record.unlink()


def install(source):
    path = Path.home() / ".local/bin/happiest-todos"
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    if path.is_file() and path.read_bytes() == source:
        return
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as stream:
        try:
            stream.write(source)
            stream.flush()
            os.fsync(stream.fileno())
            os.fchmod(stream.fileno(), 0o700)
            os.replace(stream.name, path)
        finally:
            with contextlib.suppress(FileNotFoundError):
                os.unlink(stream.name)


def tmux(*arguments, input=None):
    output = subprocess.run([*TMUX, *arguments], input=input, capture_output=True, text=True, timeout=5, check=True)
    return output.stdout


def blank_prompt(session_id, command, x, row):
    if session_id.startswith("codex-") and command == "codex":
        marker = "›"
    elif session_id.startswith("claude-") and (command == "claude" or re.fullmatch(r"\d+\.\d+\.\d+", command)):
        marker = "❯"
    elif session_id.startswith("agy-") and command == "agy":
        marker = ">"
    else:
        return False
    # Prefer an empty prompt, or the dim placeholder drawn by the CLI.
    plain = SGR.sub("", row)
    prefix = re.match(r"^ {0,3}" + re.escape(marker) + r"(?= |$)", plain)
    if not prefix or x != len(prefix.group()) + 1:
        return False
    suffix = plain[prefix.end():].strip()
    return not suffix or bool(re.search(r"\x1b\[(?:0;)?2m\s*" + re.escape(suffix), row))


def empty_writer(session_id):
    inspect = "#{pane_id}|#{cursor_x}|#{cursor_y}|#{pane_in_mode}|#{pane_dead}|#{pane_current_command}"
    pane, x, y, mode, dead, command = tmux("display-message", "-p", "-t", session_id + ":", inspect).strip().split("|", 5)
    if not re.fullmatch(r"%\d+", pane) or mode != "0" or dead != "0":
        raise Invalid("The Todos writer is not at an empty CLI prompt.")
    rows = tmux("capture-pane", "-p", "-e", "-t", pane).splitlines()
    if int(y) >= len(rows) or not blank_prompt(session_id, command, int(x), rows[int(y)]):
        raise Invalid("The Todos writer is not at an empty CLI prompt. Clear the draft or finish the current prompt.")
    return pane, inspect, x, y, mode, dead, command


def request_update(session_id, today=None, instruction=""):
    # Reuse bracketed paste, as with Tied. A scheduled update must never replace
    # a draft, submit a permission dialog, or send input to a shell.
    if not re.fullmatch(r"(?:claude|codex|agy)-[0-9a-fA-F-]{36}", session_id):
        raise Invalid("Invalid writer session")
    if len(instruction) > 280 or re.search(r"[\x00-\x1f\x7f-\x9f\u2028\u2029]", instruction):
        raise Invalid("The Todos instruction must be one line and at most 280 characters.")
    today = day_date(today, "today") if today is not None else datetime.date.today()
    with locked():
        pane, inspect, x, y, mode, dead, command = empty_writer(session_id)
        import uuid
        buffer = "happiest-todos-" + uuid.uuid4().hex
        last_day = today + datetime.timedelta(days=13)
        prompt = UPDATE.format(today=today, last_day=last_day)
        if instruction.strip():
            prompt += " User instruction for this update: " + instruction
        tmux("load-buffer", "-b", buffer, "-", input=prompt)
        try:
            if tmux("display-message", "-p", "-t", pane, inspect).strip() != "|".join([pane, x, y, mode, dead, command]):
                raise Invalid("The Todos writer changed. Try again from an empty prompt.")
            tmux("paste-buffer", "-d", "-p", "-b", buffer, "-t", pane, ";", "send-keys", "-t", pane, "Enter")
        finally:
            with contextlib.suppress(subprocess.SubprocessError):
                tmux("delete-buffer", "-b", buffer)


class Parser(argparse.ArgumentParser):
    def error(self, message):
        raise Invalid(message)


def main(args):
    structured = "--json" in args
    args = [arg for arg in args if arg != "--json"]
    try:
        if args == ["_watch"]:
            watch()
            return 0
        if len(args)==2 and args[0]=="_draft":
            print(json.dumps(draft(args[1]),ensure_ascii=False,separators=(",",":")))
            return 0
        if args == ["_app_show"]:
            print(json.dumps(show(), ensure_ascii=False))
            return 0
        if args == ["_install"]:
            install(sys.stdin.buffer.read(100_000))
            return 0
        if len(args) in (2, 3) and args[0] in ("_request", "_request_text"):
            instruction = ""
            if args[0] == "_request_text":
                raw = sys.stdin.buffer.read(1121)
                if len(raw) > 1120:
                    raise Invalid("The Todos instruction exceeds the input limit.")
                instruction = raw.decode("utf-8")
            request_update(*args[1:], instruction=instruction)
            return 0
        if args in ([], ["help"], ["--help"], ["-h"]):
            result, summary, next_step = {"help": HELP}, HELP, "Run happiest-todos show, then write a validated timeline."
        elif args == ["--version"]:
            result, summary, next_step = {"version": VERSION}, str(VERSION), "Run happiest-todos help for usage."
        else:
            parser = Parser(add_help=False)
            subs = parser.add_subparsers(dest="command", required=True)
            subs.add_parser("show", add_help=False)
            for name in ("preview","write","merge"):
                cmd=subs.add_parser(name,add_help=False)
                cmd.add_argument("file", nargs="?", default="-")
                cmd.add_argument("--base", required=name=="merge")
                if name=="merge":
                    cmd.add_argument("--original", required=True)
            for name in ("done", "undone"):
                subs.add_parser(name, add_help=False).add_argument("id")
            opts = parser.parse_args(args)
            if opts.command in ("write","preview","merge"):
                def document(path):
                    if path=="-":
                        return load(sys.stdin.buffer)
                    with open(path,"rb") as data:
                        return load(data)
                result=transaction(document(opts.file),opts.base,preview=opts.command!="write",
                                   original=document(opts.original) if opts.command=="merge" else None)
                summary = ("Saved" if opts.command=="write" else "Preview") + " · " + json.dumps(
                    {k:len(v) for k,v in result["diff"].items()})
            elif opts.command in ("done", "undone"):
                result = check(opts.id, opts.command == "done")
                summary = f"{opts.id}: {opts.command}."
            else:
                result = show()
                content = result["content"]
                summary = "No Todos yet."
                if content:
                    items, done = list(all_items(content)), set(result["done"])
                    summary = f"{content['date']} · {len(done)}/{len(items)} done"
                    if content.get("plans"):
                        summary += f" · {len(content['plans'])} preview dates"
                    for item in items[:8]:
                        status = "✓" if item["id"] in done else "·"
                        summary += f"\n{status} {item['id']} | {item['time']} | {item['title']}"
                    if len(items) > 8:
                        summary += f"\n+{len(items) - 8} more"
            next_step = "Run happiest-todos show --json for full contents, or help for the format." if opts.command == "show" else "Run happiest-todos show to check the timeline."
        if structured:
            print(json.dumps({"ok": True, "result": result}, ensure_ascii=False, separators=(",", ":")))
        else:
            print(summary)
            if "revision" in result:
                print("Revision: "+result["revision"])
            print("Next: " + next_step)
        return 0
    except (OSError, ValueError, subprocess.SubprocessError) as error:
        next_step = ("Run happiest-todos show for the current revision, then write --base REVISION FILE "
                     "or merge --base REVISION --original ORIGINAL FILE." if isinstance(error, Stale)
                     else "Correct the reported field or check the file access, then retry.")
        if args and args[0].startswith("_"):
            print(str(error), file=sys.stderr)
        elif structured:
            print(json.dumps({"ok": False, "error": {"message": str(error), "next": next_step, **getattr(error,"detail",{})}}, ensure_ascii=False, separators=(",", ":")))
        else:
            print(str(error))
            print("Next: " + next_step)
        return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
