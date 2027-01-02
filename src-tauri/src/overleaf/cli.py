#!/usr/bin/env python3
"""Access the project authorized for the current local Happiest session."""
import argparse
import base64
import json
from pathlib import Path
import socket
import sys


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--json", action="store_true")
    commands = parser.add_subparsers(dest="kind", required=True)
    commands.add_parser("context", help="Identify the linked project and available commands")
    commands.add_parser("tree")
    feedback = commands.add_parser("feedback", help="Reply to a PDF question with plain text from stdin")
    feedback.add_argument("id", help="Question UUID supplied by the PDF note")
    feedback.add_argument("--option", action="append", metavar="CHOICE",
                          help="Optional: repeat for 2 to 4 alternatives, recommended first (240 UTF-8 bytes each)")
    commands.add_parser("read").add_argument("path")
    commands.add_parser("status").add_argument("id")
    propose = commands.add_parser("propose")
    propose.add_argument("id", help="Stable identifier for retrying this suggestion")
    propose.add_argument("base", help="Document revision returned by read")
    propose.add_argument("description")
    propose.add_argument("operation", choices=("replace",))
    propose.add_argument("path")
    upload = commands.add_parser("upload", help="Queue one or more local files for approval")
    upload.add_argument("--folder", default="", help="Existing Overleaf destination folder (defaults to the project root)")
    upload.add_argument("id", help="Stable identifier for retrying this suggestion")
    upload.add_argument("description")
    upload.add_argument("files", nargs="+", type=Path)
    delete = commands.add_parser("delete", help="Queue up to 20 project files for deletion approval")
    delete.add_argument("id", help="Stable identifier for retrying this suggestion")
    delete.add_argument("path", nargs="?", help="Exact path to a file inside the project")
    delete.add_argument("description", nargs="?")
    delete.add_argument("--file", nargs=2, metavar=("PATH", "REASON"), action="append",
                        help="Repeat for each file in a batch")
    args = parser.parse_args()
    request = {"kind": args.kind}
    if args.kind == "feedback":
        if args.option:
            if not 2 <= len(args.option) <= 4:
                feedback.error("supply 2 to 4 choices or omit --option")
            request["options"] = args.option
        data = sys.stdin.buffer.read(8193)
        if len(data) > 8192:
            feedback.error("feedback exceeds 8192 UTF-8 bytes")
        try:
            request.update(id=args.id, text=data.decode("utf-8"))
        except UnicodeDecodeError:
            feedback.error("feedback must be UTF-8 text")
    if args.kind == "read":
        request["path"] = args.path
    if args.kind in ("status", "propose", "upload", "delete"):
        request["id"] = args.id
    if args.kind == "delete":
        if args.file:
            if args.path is not None or args.description is not None:
                delete.error("use either PATH REASON or repeated --file PATH REASON")
            if len(args.file) > 20:
                delete.error("at most 20 files are allowed in one request")
            request.update(kind="deleteBatch", files=[
                {"path": path, "description": reason} for path, reason in args.file
            ])
        elif args.path is not None and args.description is not None:
            request.update(path=args.path, description=args.description)
        else:
            delete.error("provide a project file path and a reason for each file")
    if args.kind == "propose":
        edit = {"kind": args.operation, "path": args.path}
        data = sys.stdin.buffer.read(2 * 1024 * 1024 + 1)
        if len(data) > 2 * 1024 * 1024:
            propose.error("source exceeds the file size limit")
        edit["text"] = data.decode("utf-8")
        request.update(base=args.base, description=args.description, edit=edit)
    if args.kind == "upload":
        if len(args.files) > 20:
            upload.error("at most 20 files are allowed in one request")
        remaining = 20 * 1024 * 1024
        files = []
        for path in args.files:
            try:
                if not path.is_file():
                    upload.error(f"{path} is not a regular file")
                with path.open("rb") as source:
                    data = source.read(remaining + 1)
            except OSError:
                upload.error(f"could not read {path}")
            if len(data) > remaining:
                upload.error("the upload batch exceeds 20 MiB")
            remaining -= len(data)
            files.append({"name": path.name, "data": base64.b64encode(data).decode("ascii")})
        request.update(folder=args.folder, description=args.description, files=files)

    try:
        with socket.socket(socket.AF_UNIX) as connection:
            connection.settimeout(150)
            connection.connect(str(Path.home() / ".cache/happiest/overleaf/agent.sock"))
            connection.sendall(json.dumps(request, ensure_ascii=False).encode() + b"\n")
            with connection.makefile("rb") as stream:
                reply = json.loads(stream.readline(64 * 1024 * 1024))
    except (OSError, ValueError):
        reply = {"error": "Overleaf is unavailable. Open Happiest and check this session's authorization."}
    if "error" in reply:
        print(json.dumps(reply, ensure_ascii=False) if args.json else reply["error"], file=sys.stderr)
        return 1
    result = reply["result"]
    if args.json:
        print(json.dumps(result, ensure_ascii=False))
    elif args.kind == "context":
        project = result["project"]
        print("Overleaf project:", json.dumps(project["name"], ensure_ascii=False))
        print("Project ID:", project["id"])
        cli = 'python3 "$HOME/.cache/happiest/overleaf/happiest-overleaf.py"'
        print("Available commands in this session:")
        print(f"  {cli} tree")
        print(f"  {cli} --json read <file>")
        if "feedback" in result.get("commands", []):
            print(f"  {cli} feedback <question-id> < answer.txt")
            print("  Reply only to a requested PDF review. Use plain text (up to 8192 UTF-8 bytes). This does not edit the paper.")
            if result.get("feedbackOptions"):
                print("  For an author decision, add --option 'Recommended change' --option 'Alternative' before < answer.txt.")
                print("  Supply 2 to 4 distinct, single-line choices (up to 240 UTF-8 bytes each), recommended first.")
        if result["canProposeTextChanges"]:
            print(f"  {cli} propose <id> <revision-from-read> '<summary>' replace <file> < revised-source.tex")
            print(f"  {cli} upload --folder <destination-folder> <id> '<summary>' <file1> <file2>")
            print("  Uploads go to the requested folder after the user approves them.")
            print(f"  {cli} delete <id> <project-file-path> '<reason>'")
            print(f"  {cli} delete <id> --file <path1> '<reason1>' --file <path2> '<reason2>'")
            print("  Submit related deletions as one batch with a reason for every file. The user approves the batch in Happiest.")
            print("  Proposed edits require approval in Happiest. Use a stable ID when retrying.")
        else:
            print("  This connection is read-only. You can list and read files.")
        print(f"  {cli} status <id>")
        guide = result.get("writingGuide")
        if guide:
            print("\nWriting collaboration guide:")
            for rule in guide:
                print("- " + rule["en"])
    elif args.kind == "tree":
        print("Version:", result["version"])
        print("\n".join(item["path"] for item in result["files"]))
        print("Next: read the current version of the document you want to edit.")
    elif args.kind == "read":
        print("Version:", result["version"])
        print(result["text"])
        print("Next: use this version to propose a change.")
    else:
        print(result["id"], result["status"])
        if result.get("kind") == "delete":
            for item in result.get("deletions", [result]):
                print(item["status"], item["path"], "-", item["description"])
            if result.get("error"):
                print(result["error"])
        if result.get("kind") == "upload":
            print("Destination:", result["path"])
            for item in result["files"]:
                print(item["status"], item["name"], f'({item["size"]} bytes)')
                if item.get("temporary"):
                    print("  Check temporary filename:", item["temporary"])
            if result.get("error"):
                print(result["error"])
        if result["status"] == "pending":
            print("Next: the user reviews this suggestion in Happiest.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
