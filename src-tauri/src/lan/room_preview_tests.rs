use super::*;
use crate::{lan::{protocol::MacFileAction, RoomArtifact}, ssh::Machine};
use futures_util::StreamExt;
use uuid::Uuid;

/// Real paired link, installed helper and local SFTP. No running CLI, session or real user data.
#[tokio::test]
#[ignore = "requires a temporary HOME and TMUX_TMPDIR"]
async fn paired_room_preview_checks_registration_and_origin() {
    let home = std::env::var("HOME").unwrap();
    assert!(home.starts_with("/tmp/happiest-room-files."));
    assert_eq!(std::env::var("TMUX_TMPDIR").unwrap(), home);
    let machine = Machine::local();
    let group = Uuid::new_v4().to_string();
    let lead = format!("codex-{}", Uuid::new_v4());
    let peer = format!("claude-{}", Uuid::new_v4());
    machine.tied_exchange(&group, "setup", json!({"members": {&lead:"Lead",&peer:"Dev"}})).await.unwrap();
    let opened = machine.tied_exchange(&group, "room_open", json!({"goal":"Check files","lead":lead})).await.unwrap();
    let folder = Path::new(&home).join(".local/share/happiest/tied").join(&group);
    let task = folder.join("room/tasks/T-1.json");
    let mut saved: serde_json::Value = serde_json::from_slice(&std::fs::read(&task).unwrap()).unwrap();
    let path = folder.join("结果 one.md");
    let escape = folder.join("link.md");
    let outside = Path::new(&home).join("private.md");
    std::fs::write(&outside, "private").unwrap();
    std::os::unix::fs::symlink(&outside, &escape).unwrap();
    std::fs::write(&path, "safe").unwrap();
    saved["artifacts"] = json!([path, escape]);
    std::fs::write(&task, saved.to_string()).unwrap();
    machine.tied_exchange(&group, "room_state", json!({"state":"closed"})).await.unwrap();
    let registration = json!({"group":group,"roomId":opened["room"]["id"],"anchor":lead,
        "task":"T-1","machineId":"local","path":path});
    let item: RoomArtifact = serde_json::from_value(registration.clone()).unwrap();
    let helper = folder.join("room.py");
    let installed = std::fs::read_to_string(&helper).unwrap();
    let (header, body) = installed.split_once('\n').unwrap();
    let prefix = "# Happiest Tied helper version: ";
    let revision = header.strip_prefix(prefix).unwrap().parse::<u64>().unwrap();
    assert!(revision > 2, "the installed Room helper must be newer than the legacy fixture");
    std::fs::write(&helper, format!("{prefix}2\n{body}")).unwrap();
    assert!(item.read(&machine).await.is_err());
    machine.tied_exchange(&group, "read", json!({})).await.unwrap();
    assert_eq!(std::fs::read_to_string(&helper).unwrap(), installed);
    assert_eq!(item.read(&machine).await.unwrap(), b"safe");

    let mut identity = Identity::generate().unwrap();
    let (legacy, phone) = (Uuid::new_v4(), Uuid::new_v4());
    identity.devices.extend([legacy, phone]);
    identity.terminal_devices.insert(phone);
    let cert = identity.certificate.clone();
    let acceptor = identity.acceptor().unwrap();
    let mut published = Published::default();
    let key = json!(["local", lead]).to_string();
    published.metadata.spaces = Some(serde_json::from_value(json!({
        "ties":[{"id":group,"members":[{"key":key,"role":"Lead"},{"key":"peer","role":"Dev"}],"tags":[],"pinned":false}],
        "assignments":{&key:{"space":"default","session":{"id":lead,"machineId":"local","agent":"codex","cwd":home}}}
    })).unwrap());
    let shared = Arc::new(HostShared {
        app: None, path: folder.join("host.json"), workspace_path: folder.join("workspace.json"),
        authorization: Mutex::new(Authorization { identity, offer: None, stopped: false }),
        published: Arc::new(Mutex::new(published)), machines: Default::default(), removals: Default::default(),
        devices: Devices::default(), terminal_slots: Semaphore::new(12), guard: Guard::default(),
    });
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let (stop, stopped) = watch::channel(false);
    let host = tokio::spawn(serve(listener, acceptor, shared.clone(), stopped));
    let open = |token, patch: serde_json::Value| {
        let cert = cert.clone();
        let mut args = registration.clone();
        args.as_object_mut().unwrap().extend(patch.as_object().unwrap().clone());
        let download = patch["download"] == true;
        let request: RoomArtifact = serde_json::from_value(args).unwrap();
        let session_id = request.anchor.clone();
        async move {
            protocol::open(&[Ipv4Addr::LOCALHOST], port, &cert, Envelope {
                token: Some(token), request: Request::MacFiles { session_id, action: if download {
                    MacFileAction::RoomDownload { request }
                } else { MacFileAction::RoomPreview { request } } },
            }).await
        }
    };
    assert!(open(legacy, json!({})).await.is_err());
    assert!(open(legacy, json!({"download":true})).await.is_err());
    let (mut stream, size) = open(phone, json!({})).await.unwrap();
    assert_eq!(size, 4);
    assert_eq!(&stream.next().await.unwrap().unwrap()[..], b"safe");
    for patch in [json!({"anchor":peer}), json!({"machineId":"remote"}), json!({"roomId":Uuid::new_v4()}),
        json!({"task":null}), json!({"task":"T-2"}), json!({"path":outside}), json!({"path":escape}),
        json!({"path":"file:///tmp/test"}), json!({"group":Uuid::new_v4()})] {
        assert!(open(phone, patch.clone()).await.is_err(), "{patch}");
        let mut download = patch.clone();
        download["download"] = serde_json::Value::Bool(true);
        assert!(open(phone, download).await.is_err(), "download {patch}");
    }
    // The real paired download path streams files larger than the preview cap.
    let large = folder.join("large.zip");
    let length = crate::remote_files::PREVIEW_LIMIT + 65543;
    {
        use std::io::{Seek, SeekFrom, Write};
        let mut file = std::fs::File::create(&large).unwrap();
        file.set_len(length).unwrap();
        file.write_all(b"start").unwrap();
        file.seek(SeekFrom::End(-3)).unwrap();
        file.write_all(b"end").unwrap();
    }
    saved["artifacts"].as_array_mut().unwrap().push(json!(large));
    std::fs::write(&task, saved.to_string()).unwrap();
    assert!(open(phone, json!({"path":large})).await.is_err());
    let (stream, size) = open(phone, json!({"path":large,"download":true})).await.unwrap();
    assert_eq!(size.as_u64(), Some(length));
    let reader = super::super::room_files::received_file(stream, length);
    let destination = Path::new(&home).join("downloaded.zip");
    crate::remote_files::save_download(reader, &destination).await.unwrap();
    assert_eq!(std::fs::metadata(&destination).unwrap().len(), length);
    {
        use std::io::{Read, Seek, SeekFrom};
        let mut file = std::fs::File::open(&destination).unwrap();
        let mut marker = [0; 5];
        file.read_exact(&mut marker).unwrap();
        assert_eq!(&marker, b"start");
        file.seek(SeekFrom::End(-3)).unwrap();
        let mut end = [0; 3];
        file.read_exact(&mut end).unwrap();
        assert_eq!(&end, b"end");
    }
    // Same paired link, actual JSON emitted by Android, real Room helper, no desktop IPC mocks.
    let round = machine.tied_exchange(&group, "room_open", json!({"goal":"Mobile decisions","lead":lead})).await.unwrap();
    let ask = std::process::Command::new("python3").arg(folder.join("exchange.approval.py"))
        .args(["--as", &lead, "--json", "ask", "--task", "T-1", "--kind", "choose", "--title", "选哪个？",
            "--option", "甲", "--option", "乙", "--item-ref", "1", path.to_str().unwrap(),
            "--file", outside.to_str().unwrap()]).output().unwrap();
    let data: serde_json::Value = serde_json::from_slice(&ask.stdout).unwrap();
    assert_eq!(data["ok"], true, "{data}");
    let id = &data["result"]["id"];
    let decision = json!({"roomId":round["room"]["id"],"task":{"id":"T-1","ask":id}});
    assert!(open(legacy, decision.clone()).await.is_err());
    let (mut stream, length) = open(phone, decision.clone()).await.unwrap();
    assert_eq!(length, 4);
    assert_eq!(&stream.next().await.unwrap().unwrap()[..], b"safe");
    let bound = json!({"roomId":round["room"]["id"],"task":{"id":"T-1","ask":id},"path":outside});
    let (mut stream, _) = open(phone, bound.clone()).await.unwrap();
    assert_eq!(&stream.next().await.unwrap().unwrap()[..], b"private");
    std::fs::write(&outside, "changed").unwrap();
    assert!(open(phone, bound).await.is_err(), "never render different bytes for a bound approval");
    std::fs::write(&outside, "private").unwrap();
    for patch in [json!({"task":{"id":"T-1","ask":"A-2"}}), json!({"task":{"id":null,"ask":id}}),
        json!({"task":{"id":"T-2","ask":id}}), json!({"anchor":peer}),
        json!({"machineId":"remote"}), json!({"roomId":opened["room"]["id"]}), json!({"path":escape}), json!({"download":true})] {
        let mut wrong = decision.clone();
        wrong.as_object_mut().unwrap().extend(patch.as_object().unwrap().clone());
        assert!(open(phone, wrong).await.is_err(), "{patch}");
    }
    let operation = |token, op: &str, payload: serde_json::Value, mac: bool| {
        let cert = cert.clone();
        let mut args = json!({"group":group,"operation":op,"payload":payload});
        let packet = if mac {
            args["kind"] = json!("tiedExchange");
            json!({"op":"mac_terminal","args":{"action":args}})
        } else {
            json!({"op":"tied_settings","args":args})
        };
        let request = serde_json::from_value(packet).unwrap();
        async move {
            protocol::open(&[Ipv4Addr::LOCALHOST], port, &cert, Envelope { token: Some(token), request })
                .await.map(|(_, reply)| reply)
        }
    };
    let post = json!({"roomId":round["room"]["id"], "kind":"say", "task":"T-1", "text":"upload",
        "messageId":uuid::Uuid::new_v4().to_string(),"attachments":[{"name":"large.txt","data":"YWJj".repeat(120000)}]});
    assert!(operation(legacy,"room_user",post.clone(),false).await.is_err());
    let sent = operation(phone,"room_user",post.clone(),false).await.unwrap();
    assert_eq!(sent["messageId"], post["messageId"]);
    let path = sent["room"]["activity"].as_array().unwrap().last().unwrap()["attachments"][0].as_str().unwrap();
    assert_eq!(std::fs::read(path).unwrap(), b"abc".repeat(120000));
    let patch = json!({"path":path, "roomId":round["room"]["id"], "task":"T-1"});
    let (_, length) = open(phone, patch.clone()).await.unwrap();
    assert_eq!(length, 360000);
    assert!(open(phone, json!({"roomId":round["room"]["id"],"task":{"id":"T-1","ask":id},"path":path})).await.is_err(),
        "a task attachment is not a decision reference");
    assert!(open(legacy, patch).await.is_err());
    let view = json!({"roomId":round["room"]["id"],"ask":id});
    let mut answer = json!({"roomId":round["room"]["id"],"ask":id,"action":"answer","choice":0,"text":"","note":"采用甲"});
    assert!(operation(legacy,"room_answer",answer.clone(),false).await.is_err());
    let mut stale = answer.clone();
    stale["roomId"] = opened["room"]["id"].clone();
    assert!(operation(phone,"room_answer",stale,false).await.is_err());
    assert_eq!(operation(phone,"room_view",view.clone(),true).await.unwrap()["card"]["state"], "pending");
    let message = Uuid::new_v4().to_string();
    let request = json!({"roomId":round["room"]["id"],"ask":id,"task":"T-1","to":lead,"text":"补充数据",
        "kind":"requestReferences","referenceVersion":0,"messageId":message});
    assert!(operation(legacy,"room_user",request.clone(),false).await.is_err());
    for mac in [false, true] {
        let response = operation(phone,"room_user",request.clone(),mac).await.unwrap();
        assert_eq!(response["messageId"], message);
        assert_eq!(response["room"]["asks"][0]["referenceRequest"]["id"], message);
    }
    let supply = std::process::Command::new("python3").arg(folder.join("exchange.approval.py"))
        .args(["--as", &lead, "--json", "ask", "--supply", id.as_str().unwrap(), &message,
            "--ref-text", "数据", "指标 88%"]).output().unwrap();
    assert!(supply.status.success(), "{}", String::from_utf8_lossy(&supply.stderr));
    let updated = operation(phone,"room_view",view.clone(),false).await.unwrap();
    assert_eq!(updated["card"]["references"][1]["text"], "指标 88%");
    assert!(operation(phone,"room_answer",answer.clone(),false).await.is_err());
    answer["referenceVersion"] = json!(1);
    let decided = operation(phone,"room_answer",answer.clone(),false).await.unwrap();
    assert_eq!(decided["room"]["asks"][0]["state"], "answered");
    assert_eq!(operation(phone,"room_view",view,false).await.unwrap()["card"]["response"]["choice"], 0);
    assert!(operation(phone,"room_answer",answer,true).await.is_err());

    shared.published.lock().unwrap().metadata.spaces.as_mut().unwrap().assignments.get_mut(&key).unwrap()
        .session.machine_id = "offline-remote".into();
    assert!(open(phone, json!({})).await.is_err());
    assert!(open(phone, json!({"machineId":"offline-remote"})).await.is_err());
    stop.send(true).unwrap();
    host.await.unwrap();
}
