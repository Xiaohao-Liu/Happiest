# Happiest Tied helper version: 3
"""Council meetings. All entry points run under the exchange membership lock.

A host and a project keep different records. Only explicit packets cross this
boundary, never a room or a meeting file. The Mac supplies current route pairs.
"""
import copy
import datetime
import json
import os
import re
import tempfile
import time
import uuid
from pathlib import Path

MAX_WIRE = 120 * 1024
TERMINAL = ("expired", "cancelled", "rejected", "accepted")
STEPS = ("pending", "delivered", "received", "running", "verified")
BOUND = ("host", "hostName", "hostContact", "target", "name", "machine", "liaison", "grant", "roomId", "lead")
FIELDS = ("deliverable", "due", "ideal", "minimum", "impact", "needs")
RISK = re.compile(r"(?i)(?:\b(?:token|password|api[_-]?key|secret)\s*[:=]|\b(?:sk-|ghp_|bearer\s)|PRIVATE KEY|(?:\d{1,3}\.){3}\d{1,3}|(?:^|\s)(?:~?[/\\]|[a-z]:\\)|https?://|localhost)")


def require(ok, message="Invalid meeting data."):
    if not ok:
        raise ValueError(message)


def text(value, limit=320):
    require(isinstance(value, str) and 0 < len(value.strip()) <= limit and
            not any(ord(c) < 32 and c != "\n" for c in value), "Check required text and length.")
    return value.strip()


def number(value, high=100000, low=0, integer=False):
    require(type(value) in ((int,) if integer else (int, float)) and low <= value <= high and
            round(value, 2) == value, "Invalid number or precision.")
    return value


def array(items, limit=12, minimum=0):
    require(isinstance(items, list) and minimum <= len(items) <= limit, "Invalid item count.")
    return items


def uid(value):
    require(isinstance(value, str) and str(uuid.UUID(value)) == value, "Invalid meeting ID.")
    return value


def date(value):
    require(datetime.date.fromisoformat(text(value, 10)).isoformat() == value, "Required: YYYY-MM-DD.")
    return value


def encoded(obj):
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode()


def write(path, obj):
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    data = encoded(obj)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as f:
        try:
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
            os.replace(f.name, path)
        finally:
            Path(f.name).unlink(missing_ok=True)


def read(path, default=None):
    try:
        return json.loads(path.read_bytes())
    except FileNotFoundError:
        return default


def binding(link):
    return {k: link[k] for k in BOUND}


def next_due(meta):
    deliveries = []
    for n, d in enumerate(meta.get("deliverables", [])):
        if isinstance(d, str):
            d = {"order":n}
        if d.get("status") not in ("done", "cancelled"):
            deliveries.append((d.get("order", n), n, d.get("due")))
    return min(deliveries)[2] if deliveries else None


def fresh(root, members, pair):
    if pair["host"] == root.name:
        return pair["hostContact"] in members
    if pair["target"] != root.name or pair["liaison"] not in members:
        return False
    if pair["roomId"] == "":
        return pair["lead"] is None
    meta = read(root / "room/room.json", {})
    return (meta.get("id") == pair["roomId"] and meta.get("state") in ("open","paused") and
            meta.get("lead") == pair.get("lead"))


def access(root):
    auth = read(root / "council/access.json", {})
    require(auth.get("expires", 0) > time.time(), "Reconnect to the Mac to refresh Council permissions.")
    return auth


NO_LIAISON = "该组没有对接人，请在 Tied 设置的「对外」页设置对接人。"


def implicit(link):
    # Revision 2 installed these markers on both ends of an inferred contact.
    return bool(link.get("fallback") or link.get("hostFallback"))


def lookup(auth, pair):
    link = auth["links"].get(pair["target"])
    if not link or implicit(link):
        return None
    if binding(link) == pair:
        return link
    # An existing group-only invitation never acquires rights to a later
    # room. Keep its original recipient, not the new round's lead.
    if (pair["roomId"] == "" and pair["lead"] is None and link["roomId"] and
            all(link[k] == pair[k] for k in BOUND if k not in ("roomId", "lead"))):
        return dict(link, due=None)
    return None


def synchronize(root, members, payload, routes, liaison):
    """Mac status and send permission are independent of meeting membership."""
    data = payload.get("councilAccess") or {}
    folder = root / "council"
    if not data and not payload.get("councilCoordinator") and not folder.exists():
        return []
    now = int(time.time())
    host = data.get("host") is True
    path = folder/"access.json"
    old = read(path, {})
    links = {}
    contact = payload.get("councilLiaison", liaison)
    appointed = contact in members and data.get("contact", contact) == contact
    missing = payload.get("councilMissing") or {}
    require(isinstance(missing, dict) and len(missing) <= 256)
    missing = {uid(k):text(v,100) for k,v in missing.items()} if host else {}
    name = data.get("name", payload.get("name"))
    for item in array(data.get("links", []), 256):
        pair = binding(item)
        target = uid(pair["target"])
        require(uid(pair["host"]) != target)
        if implicit(item):
            missing[target] = pair["name"]
            continue
        if not pair["grant"] or not appointed or not pair["liaison"] or not pair["hostContact"] or target in missing:
            continue
        if host:
            if pair["host"] != root.name or pair["hostContact"] != contact or pair["hostName"] != name:
                continue
        elif target != root.name or pair["name"] != name or pair["liaison"] != contact:
            continue
        if item.get("unresolved"):
            # During cold start the workspace and the room inbox may arrive
            # in either order. A missing snapshot grants no new access.
            previous = old.get("links",{}).get(target)
            if not previous or implicit(previous) or any(
                    previous[k] != pair[k] for k in BOUND if k not in ("roomId","lead")):
                continue
            if fresh(root,members,previous):
                links[target] = dict(previous,online=False)
            continue
        if not fresh(root, members, pair):
            continue
        if pair["roomId"] != "":
            uid(pair["roomId"])
        else:
            require(pair["lead"] is None and item.get("due") is None)
        links[target] = dict(pair, online=item.get("online") is True,
                             due=item.get("due"), evidence=item.get("evidence"))
    auth = {"host":host and appointed, "links":links, "issuedAt":payload.get("issuedAt",0),
            "missing":missing, "noHost":not appointed and (host or bool(payload.get("councilCoordinator")))}
    # Reconcile before replacing old metadata. Even choosing the same member
    # explicitly later cannot turn an inferred invitation into an approved one.
    legacy = {key:link for key,link in old.get("links",{}).items() if implicit(link)}
    if legacy:
        for record in folder.glob("*/record.json"):
            meeting = read(record)
            if meeting:
                before = copy.deepcopy(meeting)
                reconcile(root, members, old, meeting, now)
                if meeting != before:
                    save(root,meeting)
    if (all(old.get(k) == v for k,v in auth.items()) and now+16 < old.get("expires",0) <= now+30):
        auth = old
    else:
        auth["expires"] = now+30
        write(path, auth)
    packets = []
    # Final records are re-authorized lazily on read. Only active records
    # need a scan during bridge polling.
    # A permission change also invalidates inactive records, so restoring a
    # route later cannot revive an earlier grant.
    changed = old.get("links") != auth["links"] or old.get("host") != host
    for marker in sorted(folder.glob("*/record.json" if changed else "*/active")):
        m = read(marker.parent/"record.json")
        if not m:
            continue
        before = copy.deepcopy(m)
        reconcile(root, members, auth, m, now)
        if m != before:
            save(root, m)
        packets.extend(outgoing(m))
    # Leave room for pending bridge tasks in the existing bounded response.
    # The sender retains every remaining packet for the next successful poll.
    batch=[]
    size=0
    for msg in packets:
        size+=len(encoded(msg))
        if size>MAX_WIRE:
            break
        batch.append(msg)
    return batch


def save(root, m):
    m["rev"] += 1
    m["updatedAt"] = int(time.time())
    directory = root / "council" / uid(m["id"])
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    marker = directory / "active"
    active = (m["state"] not in TERMINAL if m["side"]=="host" else bool(m.get("out"))) or bool(outgoing(m))
    if active and not marker.exists():
        marker.touch(mode=0o600)
    write(directory/"record.json", m)
    if not active:
        marker.unlink(missing_ok=True)
    # Signal only the responsible session on its next context hook. Do not
    # paste into the running CLI or expose meeting text in the notice.
    if m["side"]=="project" and not m.get("revoked"):
        member = m.get("rep",m["pair"]["liaison"])
        if m.get("notice") and re.fullmatch(r"(?:codex|claude|agy)-[a-f0-9-]{36}",member):
            write(root/"council"/("notice-"+member),m["notice"])


def load(root, members, auth, mid):
    m = read(root/"council"/uid(mid)/"record.json")
    require(m, "Unknown meeting.")
    before = copy.deepcopy(m)
    reconcile(root, members, auth, m, int(time.time()))
    if m != before:
        save(root, m)
    return m


def stop(m, reason):
    m["stop"] = reason
    for p in m["projects"].values():
        if p["status"] in ("invited","represented","incomplete"):
            p["status"] = "absent" if p["online"] else "offline"
        p.pop("out", None)


def reconcile(root, members, auth, m, now):
    if m["side"] == "project":
        pair = m["pair"]
        link = lookup(auth, pair)
        if not link or not fresh(root, members, pair) or m.get("rep", pair["liaison"]) not in members:
            if implicit(auth["links"].get(pair["target"],{})):
                m["needsLiaison"] = True
            m["revoked"] = True
            m.pop("out", None)
        if now>=m["deadline"] and m.get("out",{}).get("kind")=="reply" and not m.get("actions"):
            m.pop("out",None)
        return
    for name, p in m["projects"].items():
        pair = p["pair"]
        link = lookup(auth, pair)
        if not link or not fresh(root, members, pair):
            if (implicit(auth["links"].get(pair["target"],{})) or auth.get("noHost")
                    or pair["target"] in auth.get("missing",{})):
                p["needsLiaison"] = True
            p["revoked"] = True
            p.pop("out", None)
            for a in m["deliveries"]:
                if a["group"] == pair["target"]:
                    a["warning"] = "reviewDelivered" if a["status"] != "pending" or a.get("error") else "revoked"
            continue
        if p.get("revoked"):
            continue
        if p["online"] != link["online"]:
            p["online"] = link["online"]
            if not p["online"] and p["status"] not in ("declined","absent"):
                p["resume"] = p["status"]
                p["status"] = "offline"
            elif p["online"] and p["status"] == "offline" and not m.get("stop") and "resume" in p:
                p["status"] = p.get("resume", "invited")
        if p.get("due") != link.get("due") or p.get("evidence") != link.get("evidence"):
            p["due"], p["evidence"] = link.get("due"), link.get("evidence")
            p["changed"] = True
            if p.get("opinion"):
                p["opinion"]["evidence"] = []
    if m["state"] in TERMINAL:
        return
    if now >= m["expires"] or (m["state"] == "preview" and now >= m["deadline"]):
        m["state"] = "expired"
        stop(m,"expired")
    elif m["state"] != "preview" and not m.get("stop"):
        if now >= m["deadline"]:
            stop(m,"deadline")
        elif m["used"] >= m["budget"]:
            stop(m,"budget")


def start(root, members, auth, sender, data):
    now = int(time.time())
    require(auth["host"], "Only the global coordinator hosts meetings.")
    deadline = number(data["deadline"], 4102444800, now+1, True)
    expires = number(data.get("expires",deadline+86400), 4102444800, deadline, True)
    m = dict(id=str(uuid.uuid4()), side="host", owner=sender, state="preview", rev=0, version=0,
             topic=text(data["topic"], 1200), hours=number(data["hours"], low=0.01), deadline=deadline,
             expires=expires, rounds=number(data.get("rounds",2),2,1,True), round=1,
             budget=number(data.get("budget",24),500,1,True), used=0, createdAt=now,
             projects={}, cards=[], deliveries=[])
    for raw in array(data["groups"],12,1):
        token = text(raw, 101)
        if token.startswith("@"):
            token = token[1:]
        missing = auth.get("missing",{})
        require(token not in missing, NO_LIAISON)
        link = auth["links"].get(token)
        if not link:
            require(not any(label.lower() == token.lower() for label in missing.values()), NO_LIAISON)
            hits = [v for v in auth["links"].values() if v["name"].lower() == token.lower()]
            require(len(hits)==1, "Check coordination scope. For duplicate names use the group ID from team.")
            link = hits[0]
        require(not implicit(link), NO_LIAISON)
        label = link["name"]
        if sum(v["name"].lower()==label.lower() for v in auth["links"].values()) > 1:
            label += " · " + link["target"]
        require(label not in m["projects"], "Duplicate group.")
        m["projects"][label] = dict(pair=binding(link), online=link["online"], status="preview",
                                            due=link["due"], evidence=link["evidence"], seq=0)
    require(m["budget"] >= sum(p["online"] for p in m["projects"].values()), "Increase the invitation budget.")
    save(root,m)
    return m


def packet(m, p, kind, body):
    pair = p["pair"]
    src, dest = pair["host"], pair["target"]
    if m["side"] == "project":
        src, dest = dest, src
    return {"id":m["id"],"from":src,"to":dest,"pair":pair,"kind":kind,"body":body,
            "key":str(uuid.uuid4())}


def outgoing(m):
    if m["side"] == "project":
        return [m["out"]] if m.get("out") and not m.get("revoked") else []
    packets = []
    for p in m["projects"].values():
        if p.get("out") and not p.get("revoked") and p["online"]:
            packets.append(p["out"])
    for a in m["deliveries"]:
        if a["status"] == "pending" and not a.get("warning") and not a.get("error"):
            packets.append(a["packet"])
    return packets


def invite(m):
    require(m["state"]=="preview" and all(not p.get("revoked") and not p.get("changed")
            for p in m["projects"].values()), "Review the invitation again.")
    m["state"] = "collecting"
    require(m["budget"] >= sum(p["online"] for p in m["projects"].values()),"Recheck online groups and budget.")
    for p in m["projects"].values():
        p["status"] = "invited" if p["online"] else "offline"
        if p["online"]:
            m["used"] += 1
            p["out"] = packet(m,p,"invite",{k:m[k] for k in ("topic","hours","deadline","rounds","expires")})
    if m["used"] >= m["budget"]:
        m["stop"] = "budget"
        for p in m["projects"].values():
            if p["status"]=="invited":
                p["status"]="absent"


def opinion(data, link):
    missing = [k for k in FIELDS if data.get(k) is None or data[k] == ""]
    obj = {k:text(data[k]) for k in ("deliverable","impact","needs") if k not in missing}
    if "due" not in missing:
        obj["due"] = date(data["due"])
    for key in ("ideal", "minimum"):
        if key not in missing:
            obj[key] = number(data[key])
    require("minimum" in missing or "ideal" in missing or obj["minimum"]<=obj["ideal"], "Minimum exceeds the request.")
    require(not any(RISK.search(v) for v in obj.values() if isinstance(v,str)), "Remove sensitive details from the summary.")
    refs = array(data.get("evidence",[]),4)
    require(all(r and r == link["evidence"] for r in refs),"Use only explicitly shared references.")
    return dict(obj,missing=missing,evidence=list(set(refs)),fixed=data.get("fixed") is True)


def project_action(root, members, auth, m, sender, op, data):
    pair = m["pair"]
    require(not m.get("revoked"),"Invitation no longer available.")
    if op == "receipt":
        require(sender in (pair["liaison"], m.get("rep")))
        a = m["actions"][text(data["action"],48)]
        require(data["version"] == a["source"]["version"],"Decision changed.")
        status = data["status"]
        if status == a["status"]:
            return
        require(STEPS.index(status)==STEPS.index(a["status"])+1,"Invalid action transition.")
        a["status"] = status
    else:
        require(time.time()<m["deadline"] and not m.get("declined") and not m.get("actions"),"Discussion closed.")
        if op == "represent":
            require(sender == pair["liaison"],"Only the liaison may designate a representative.")
            rep = data.get("member") or (pair["lead"] if pair["lead"] in members else sender)
            require(rep in members)
            if m.get("rep") == rep:
                return
            m["rep"], m["repToken"], m["role"] = rep, str(uuid.uuid4()), members[rep] or "Representative"
            m.pop("opinion",None)
        elif op == "decline":
            require(sender in (pair["liaison"],m.get("rep")))
            m["declined"] = True
            m.pop("opinion",None)
        elif op == "submit":
            require(sender==m.get("rep"),"The liaison must confirm you as representative.")
            obj = opinion(data, lookup(auth,pair))
            if m.get("opinion")==obj and m.get("answered")==m["round"]:
                return
            m["opinion"], m["answered"], m["opinionSeq"] = obj, m["round"], m["seq"]+1
        else:
            raise ValueError("Unknown project action.")
    m["seq"] += 1
    body = {k:m[k] for k in ("role","repToken","declined","opinion","round","seq","answered") if k in m}
    body["at"] = int(time.time())
    body["receipts"] = {k:[a["source"]["version"],a["status"]] for k,a in m["actions"].items()}
    m["out"] = packet(m,m,"reply",body)


def follow(m, data):
    require(m["state"]=="collecting" and m["round"]<m["rounds"] and not m.get("stop"),"No further round.")
    entries = {name:p for name,p in m["projects"].items() if p["status"]=="submitted" and not p.get("revoked")}
    require(sum(p["opinion"]["ideal"] for p in entries.values())>m["hours"],"No resource conflict.")
    conflicts = [p for p in entries.values() if not p["opinion"]["fixed"] and p["opinion"]["ideal"]>0]
    require(conflicts and m["budget"]-m["used"]>=len(conflicts),"Check the conflict list and remaining budget.")
    require(not RISK.search(text(data["question"])), "Use only a short, non-sensitive conflict summary.")
    m["round"] += 1
    for p in conflicts:
        m["used"] += 1
        p["follow"] = True
        p["out"] = packet(m,p,"follow",dict(round=2,question=text(data["question"])))
    if m["used"]>=m["budget"]:
        m["stop"]="budget"


def action(raw, with_room):
    identifier = text(raw.get("id"),48)
    require(re.fullmatch(r"[A-Za-z0-9_-]+",identifier))
    task = raw.get("task", "T-1" if with_room else "")
    if with_room:
        require(re.fullmatch(r"T-[1-9][0-9]{0,3}",task))
    else:
        require(task == "", "Omit the task for an idle group.")
    return dict(id=identifier, text=text(raw.get("text")), personal=raw.get("personal") is True, task=task)


def proposal(m, data, user):
    require(m["state"] in (("decision","returned") if user else ("collecting","returned")))
    require(len(m["cards"])<64,"Start another meeting after 64 decision versions.")
    eligible = {n:p for n,p in m["projects"].items() if not p.get("revoked") and p["status"]=="submitted"}
    require(isinstance(data["allocations"],dict) and set(eligible)==set(data["allocations"]),
            "Allocate only to confirmed participants, including deferred deliverables.")
    card = {k:text(data[k],800) for k in ("recommendation","alternative","tradeoff")}
    card["assumptions"] = [text(t) for t in array(data.get("assumptions",[]))]
    card["allocations"] = {}
    ideal = minimum = total = count = 0
    card["below"] = []
    for name,p in eligible.items():
        raw = data["allocations"][name]
        opinion = p["opinion"]
        hours = number(raw["hours"])
        ideal += opinion["ideal"]
        minimum += opinion["minimum"]
        total += hours
        if hours < opinion["minimum"]:
            require(raw.get("exception") in ("defer","reduce"),"Mark below-minimum items defer or reduce for user review.")
            card["below"].append(name)
        actions = [action(a, p["pair"]["roomId"]) for a in array(raw.get("actions",[]),8)]
        require(len(set(a["id"] for a in actions))==len(actions),"Duplicate action ID in one group.")
        require(actions or raw.get("exception")=="defer","Provide an action or defer this group.")
        count += len(actions)
        card["allocations"][name] = dict(hours=hours, reason=text(raw["reason"]), actions=actions,
            exception=raw.get("exception") if name in card["below"] else None, opinion=opinion,
            representative=p["role"], repToken=p["repToken"], seq=p["seq"], due=p.get("due"))
    require(count<=32)
    total = round(total,2)
    require(total<=m["hours"],"Over budget by %.2f hours." % (total-m["hours"]))
    card.update(total=total, ideal=round(ideal,2), minimum=round(minimum,2), reduction=round(ideal-total,2),
                version=m["version"]+1, createdAt=int(time.time()))
    require(len(encoded(card))<=56000, "Reduce the size of the proposal.")
    m["version"] += 1
    m["cards"].append(card)
    m["state"] = "decision"
    for p in m["projects"].values():
        if p["status"] in ("invited","represented","incomplete"):
            p["status"]="absent" if p["online"] else "offline"
        p.pop("out",None)
        if user:
            p.pop("changed",None)


def approve(m, data):
    require(m["state"]=="decision","Decision has already changed.")
    card = m["cards"][-1]
    require(not card["below"] or data.get("confirmBelow") is True,"Confirm all below-minimum tradeoffs.")
    require(all(not p.get("changed") for p in m["projects"].values()),"Review changed dates or representatives.")
    for name,line in card["allocations"].items():
        p = m["projects"][name]
        pair = p["pair"]
        require(not p.get("revoked") and p["online"] and p["status"]=="submitted" and
                p["seq"]==line["seq"] and p["repToken"]==line["repToken"], "Participation changed.")
        for a in line["actions"]:
            source = dict(machine=pair["machine"],group=pair["target"],roomId=pair["roomId"],
                          task=a["task"],host=pair["host"],meeting=m["id"],version=m["version"],
                          action=a["id"], representative=p["role"])
            draft = dict(action=a, source=source, repToken=p["repToken"], seq=p["seq"], due=p.get("due"))
            m["deliveries"].append(dict(group=pair["target"],name=name,status="pending",
                                         packet=packet(m,p,"action",draft)))
    m["state"] = "accepted"
    m["resolvedAt"] = int(time.time())


def receive_action(root, m, body):
    a = action(body["action"], m["pair"]["roomId"])
    s = body["source"]
    pair = m["pair"]
    require(m.get("repToken") and body["repToken"]==m["repToken"] and not m.get("declined"))
    require(s["machine"]==pair["machine"] and s["group"]==root.name and s["roomId"]==pair["roomId"] and
            s["meeting"]==m["id"] and s["host"]==pair["host"] and s["task"]==a["task"] and
            s["action"]==a["id"] and s["representative"]==m["role"])
    number(s["version"],100000,1,True)
    old = m["actions"].get(a["id"])
    if old:
        require(old["source"]==s and old["action"]==a,"This action already exists with different content.")
        return old["status"]
    require(not m["actions"] or next(iter(m["actions"].values()))["source"]["version"]==s["version"],
            "A different resolution was already delivered.")
    require(body["seq"]==m.get("opinionSeq",m["seq"]))
    if pair["roomId"]:
        require(body["due"]==next_due(read(root/"room/room.json")))
        require((root/"room/tasks"/(a["task"]+".json")).is_file(), "Original room task is unavailable.")
    else:
        require(body["due"] is None)
    m["actions"][a["id"]] = dict(source=s, action=a, status="delivered", at=int(time.time()))
    return "delivered"


def receive_reply(m, p, body, link):
    seq = number(body["seq"], 10**8, 1, True)
    if seq <= p["seq"]:
        return
    if m["state"]=="accepted":
        require(body.get("receipts"),"Decision already taken.")
        require(p["repToken"]==body["repToken"])
        for a in m["deliveries"]:
            item = a["packet"]["body"]
            if a["group"]!=p["pair"]["target"]:
                continue
            receipt = body["receipts"].get(item["action"]["id"])
            if receipt and receipt[0]==m["version"] and STEPS.index(receipt[1])>STEPS.index(a["status"]):
                a["status"] = receipt[1]
                a.pop("error",None)
        p["seq"] = seq
        return
    require(m["state"] in ("collecting","returned","decision") and not m.get("stop") and
            time.time()<m["deadline"] and body["round"]==m["round"],"Discussion closed or round changed.")
    require(p["status"]!="declined")
    old = p.get("opinion")
    if body.get("declined"):
        p["status"] = "declined"
        p.pop("opinion",None)
    else:
        if p.get("repToken") and p["repToken"]!=body["repToken"]:
            p["changed"] = True
        p.update(repToken=uid(body["repToken"]),role=text(body["role"],80),status="represented")
        p.pop("opinion",None)
        if "opinion" in body:
            obj = opinion(body["opinion"],link)
            if old and old.get("due")!=obj.get("due"):
                p["changed"] = True
            p.update(opinion=obj, status="incomplete" if obj["missing"] else "submitted", answered=body["answered"])
    p.update(seq=seq, at=body["at"], resume=p["status"])
    if m["state"]=="decision":
        p["changed"] = True


def receive(root, members, auth, packet):
    pair, kind, body = packet["pair"], packet["kind"], packet["body"]
    mid = uid(packet["id"])
    link = lookup(auth,pair)
    require(link and link["online"] and fresh(root,members,pair), "Grant, connection or room changed.")
    reply = kind=="reply"
    require(packet["to"]==root.name==(pair["host"] if reply else pair["target"]) and
            packet["from"]==(pair["target"] if reply else pair["host"]))
    path = root/"council"/mid/"record.json"
    now = int(time.time())
    status = "delivered"
    if kind=="invite" and not path.exists():
        require(pair == binding(link) and now<body["deadline"] and pair["liaison"] in members)
        if not pair["roomId"]:
            require(read(root/"room/room.json",{}).get("state") not in ("open","paused"), "Refresh the current round.")
        m = dict(id=mid, side="project", rev=0, pair=pair, round=1, seq=0, state="invited",
                 actions={}, notice=uid(packet["key"]), invite=body, **{k:body[k] for k in ("topic","hours","deadline","expires","rounds")})
        save(root,m)
    else:
        m = load(root,members,auth,mid)
        before = copy.deepcopy(m)
        if reply:
            p = next((p for p in m["projects"].values() if p["pair"]["target"]==pair["target"]),None)
            require(p)
            require(p["pair"]==pair and not p.get("revoked"))
            receive_reply(m,p,body,link)
        else:
            require(m["pair"]==pair and not m.get("revoked"))
            if kind=="invite":
                require(body==m["invite"])
            elif kind=="action":
                status = receive_action(root,m,body)
            elif kind=="follow":
                require(now<m["deadline"] and body["round"]==2 and m["rounds"]==2 and m.get("rep") and
                        not m.get("declined") and m.get("question",body["question"])==body["question"])
                m.update(round=2, question=text(body["question"]))
            else:
                raise ValueError("Unknown packet.")
        if m != before:
            if not reply:
                m["notice"] = uid(packet["key"])
            save(root,m)
    return {"key":uid(packet["key"]), "status":status}


def acknowledge(root,members,auth,data):
    msg = data["packet"]
    m = load(root,members,auth,msg["id"])
    if msg not in outgoing(m):
        return {}
    error = data.get("failed") is True
    require(error or data["receipt"]["key"]==msg["key"])
    if msg["kind"]=="action":
        a = next(a for a in m["deliveries"] if a["packet"]==msg)
        if error:
            a["error"]="deliveryUnconfirmed"
        else:
            a["status"]=data["receipt"]["status"]
            require(a["status"] in STEPS[1:])
            a["at"]=int(time.time())
    elif error:
        return {}
    elif msg["kind"]=="reply":
        m.pop("out")
    else:
        p=next(p for p in m["projects"].values() if p["pair"]==msg["pair"])
        p.pop("out")
        p["sent"]=int(time.time())
    save(root,m)
    return {}


def view(m, sender=None, brief=False, version=None):
    """App can inspect bindings. Agent projections omit stable session keys and grants."""
    result = {k:m[k] for k in ("id","rev","side","state","topic","hours","round","rounds","deadline","expires",
                                "budget","used","version","stop","createdAt","updatedAt","resolvedAt") if k in m}
    if m["side"]=="project":
        require(not m.get("revoked") and (not sender or sender in (m.get("rep"), m["pair"]["liaison"])),
                "This meeting is unavailable.")
        result.update({k:m[k] for k in ("question","role","opinion","declined") if k in m})
        result.update(host=m["pair"]["hostName"], state="declined" if m.get("declined") else
                      "actions" if m["actions"] else "closed" if time.time()>=m["deadline"] else
                      "submitted" if m.get("opinion") else "represented" if m.get("rep") else "invited")
        if not brief:
            result["actions"] = list(m["actions"].values())
        return result
    require(not sender or sender==m["owner"], "Only the meeting host can inspect this meeting.")
    if not sender:
        result["owner"] = m["owner"]
    result["projects"] = {}
    withdrawn = False
    for name,p in m["projects"].items():
        if p.get("revoked"):
            withdrawn=True
            if not sender:
                result["projects"][name] = {"status":"revoked","group":p["pair"]["target"]}
                if p.get("needsLiaison"):
                    result["projects"][name]["needsLiaison"] = True
            continue
        fields = ("status","online","changed","role","answered","sent","follow","at")
        item = {k:p[k] for k in fields if k in p}
        if not brief and p.get("opinion"):
            item["opinion"]=p["opinion"]
        if not sender:
            pair = p["pair"]
            item.update(group=pair["target"],machine=pair["machine"],roomId=pair["roomId"],lead=pair["lead"],
                        liaison=pair["liaison"],due=p.get("due"),evidence=p.get("evidence"))
        if sender and p.get("changed"):
            item.pop("opinion",None)
        result["projects"][name]=item
    if brief:
        return result
    if m["cards"] and not (sender and (withdrawn or any(p.get("changed") for p in m["projects"].values()))):
        card = copy.deepcopy(m["cards"][number(version,len(m["cards"]),1,True)-1 if version else -1])
        for line in card["allocations"].values():
            line.pop("repToken",None)
            line.pop("seq",None)
        result["card"]=card
        if version is not None and version!=m["version"]:
            result.update(version=version,readOnly=True,deliveries=[],todos=[])
            return result
    result["deliveries"]=[]
    result["todos"]=[]
    for a in m["deliveries"]:
        body=a["packet"]["body"]
        if sender and a.get("warning"):
            continue
        item=dict(status=a["status"],name=a["name"],action=body["action"])
        item.update({k:a[k] for k in ("at","warning","error") if k in a})
        if not sender:
            item["source"]=body["source"]
            if body["action"]["personal"] and not a.get("warning"):
                result["todos"].append(item)
        result["deliveries"].append(item)
    return result


def listing(root,members,auth,sender):
    rows=[]
    for path in (root/"council").glob("*/record.json"):
        m=load(root,members,auth,path.parent.name)
        if not sender and m["side"]!="host":
            continue
        try:
            rows.append(view(m,sender,True))
        except ValueError:
            continue
    return {"meetings":sorted(rows,key=lambda r:r["updatedAt"],reverse=True)}


def run(root,members,op,data,sender=None):
    require(isinstance(data,dict) and len(encoded(data))<MAX_WIRE)
    auth=access(root)
    if op=="start":
        require(not auth.get("noHost"),NO_LIAISON)
        host_contact=next(iter(auth["links"].values()),{}).get("hostContact")
        require(not any(link.get("hostFallback") for link in auth["links"].values()),NO_LIAISON)
        author=sender or host_contact
        require(not auth.get("links") or host_contact in members,NO_LIAISON)
        require(not auth.get("links") or author in members)
        return view(start(root,members,auth,author,data),sender)
    if op=="list":
        return listing(root,members,auth,sender)
    m=load(root,members,auth,data["id"])
    if op=="show":
        require(sender or m["side"]=="host")
        if data.get("cardVersion") is not None:
            number(data["cardVersion"],m.get("version",0),1,True)
        result=view(m,sender,version=data.get("cardVersion"))
        if m["side"]=="project":
            result["allowedEvidence"]=lookup(auth,m["pair"]).get("evidence")
        return result
    if sender:
        if m["side"]=="project":
            project_action(root,members,auth,m,sender,op,data)
        else:
            require(m["owner"]==sender and op in ("follow","propose"))
            if op=="follow":
                follow(m,data)
            else:
                proposal(m,data,False)
    else:
        require(m["side"]=="host")
        require(m["rev"]==data["rev"] and m["version"]==data["version"],"Meeting changed. Reload before deciding.")
        if op in ("retry","retry_action"):
            require(m["state"]=="accepted")
            failed = [a for a in m["deliveries"] if a["status"]=="pending" and a.get("error") and not a.get("warning")]
            # A separate operation makes older helpers reject instead of retrying all.
            if op=="retry_action":
                failed = [a for a in failed if a["group"]==data.get("group") and
                          a["packet"]["body"]["action"]["id"]==data.get("action")]
                require(len(failed)==1, "This action cannot be retried. Refresh the meeting.")
            for a in failed:
                a.pop("error")
        else:
            require(m["state"] not in TERMINAL,"Decision is final.")
            if op=="invite":
                require(data.get("reviewed") is True, "Confirm invitation and materials.")
                require(not RISK.search(m["topic"]) or data.get("riskConfirmed") is True,"Review sensitive content.")
                invite(m)
            elif op=="cancel":
                require(m["state"]=="preview")
                m["state"]="cancelled"
            elif op=="edit":
                proposal(m,data,True)
            elif op=="accept":
                require(not RISK.search(json.dumps(m["cards"][-1]["allocations"],ensure_ascii=False))
                        or data.get("riskConfirmed") is True,"Review action content.")
                approve(m,data)
            elif op in ("return","reject"):
                require(m["state"] in ("decision","returned","collecting"))
                m["state"]="returned" if op=="return" else "rejected"
                for p in m["projects"].values():
                    p.pop("out",None)
            else:
                raise ValueError("Unknown Council operation.")
    save(root,m)
    return view(m,sender)


def app(root,members,operation,data):
    if operation=="council_ui":
        return run(root,members,data["op"],data)
    if operation=="council_import":
        return receive(root,members,access(root),data)
    if operation=="council_ack":
        return acknowledge(root,members,access(root),data)
    raise ValueError("Unknown Council operation.")


def agent(root,members,args):
    if args.command=="guide":
        guide = [
            "Use council list; council show --id ID. Add --json for structured output.",
            "Pass --data JSON to the following commands. Times are Unix seconds. Do not include private messages or files.",
            "Host: council start with topic, hours, groups (unique display names or exact group IDs from team, IDs required for duplicates), deadline, rounds (1 or 2), budget (contacts), optional expires. Wait for user approval.",
            "Liaison: council represent --id ID with optional member (defaults to project lead), or decline.",
            "Representative: submit --id ID with deliverable, due (YYYY-MM-DD), ideal and minimum hours, impact, needs, optional fixed and evidence (only references in allowedEvidence).",
            "Host: follow --id ID with question for conflicting groups. Then propose --id ID with recommendation, alternative, tradeoff, assumptions[] and allocations keyed exactly as in the projects object from council show.",
            "Each allocation has hours, reason, optional exception (defer or reduce), actions [{id,text,personal}]. Omit task unless referencing a known task in the invited round. Only the user decides. Do not silently cut minimum requirements.",
            "Projects: receipt --id ID with version, action ID (action) and status received, running, then verified after actual project verification.",
        ]
        return {"guide":guide,"next":"Use council list."}, guide
    data=json.loads(args.data)
    require(isinstance(data,dict))
    if args.id:
        data["id"]=args.id
    result=run(root,members,args.command,data,args.sender)
    lines=[json.dumps(result,ensure_ascii=False)]
    result["next"]="Use council list or council show --id ID. Only the user may approve invitations and decisions."
    return result,lines

