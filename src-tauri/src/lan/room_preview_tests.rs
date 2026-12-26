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
    std::fs::write(&helper, installed.replacen("version: 3", "version: 2", 1)).unwrap();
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
        let request: RoomArtifact = serde_json::from_value(args).unwrap();
        let session_id = request.anchor.clone();
        async move {
            protocol::open(&[Ipv4Addr::LOCALHOST], port, &cert, Envelope {
                token: Some(token), request: Request::MacFiles { session_id, action: MacFileAction::RoomPreview { request } },
            }).await
        }
    };
    assert!(open(legacy, json!({})).await.is_err());
    let (mut stream, size) = open(phone, json!({})).await.unwrap();
    assert_eq!(size, 4);
    assert_eq!(&stream.next().await.unwrap().unwrap()[..], b"safe");
    for patch in [json!({"anchor":peer}), json!({"machineId":"remote"}), json!({"roomId":Uuid::new_v4()}),
        json!({"task":null}), json!({"task":"T-2"}), json!({"path":outside}), json!({"path":escape}),
        json!({"path":"file:///tmp/test"}), json!({"group":Uuid::new_v4()})] {
        assert!(open(phone, patch.clone()).await.is_err(), "{patch}");
    }
    shared.published.lock().unwrap().metadata.spaces.as_mut().unwrap().assignments.get_mut(&key).unwrap()
        .session.machine_id = "offline-remote".into();
    assert!(open(phone, json!({})).await.is_err());
    assert!(open(phone, json!({"machineId":"offline-remote"})).await.is_err());
    stop.send(true).unwrap();
    host.await.unwrap();
}
