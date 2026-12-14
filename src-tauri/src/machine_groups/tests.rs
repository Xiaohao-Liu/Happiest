use crate::ssh::{Login, Machine, SshError};
use russh::{server, Channel, ChannelId};
use std::{path::PathBuf, sync::Arc};
use tokio::net::{TcpListener, TcpStream};

#[derive(Clone)]
struct Fixture {
    password: &'static str,
    target: Option<u16>,
    public_key: Option<russh::keys::PublicKey>,
    key_install: Option<KeyInstall>,
}

#[derive(Clone)]
struct KeyInstall {
    home: PathBuf,
    pending: Option<ChannelId>,
    stdin: Vec<u8>,
}

impl Fixture {
    fn accepts_key(&self, user: &str, offered: &russh::keys::PublicKey) -> bool {
        user == "test"
            && self
                .public_key
                .as_ref()
                .is_some_and(|key| key.key_data() == offered.key_data())
            && self.key_install.as_ref().is_none_or(|install| {
                std::fs::read_to_string(install.home.join(".ssh/authorized_keys"))
                    .unwrap_or_default()
                    .lines()
                    .filter_map(|line| russh::keys::PublicKey::from_openssh(line).ok())
                    .any(|key| key.key_data() == offered.key_data())
            })
    }
}
impl server::Handler for Fixture {
    type Error = russh::Error;
    async fn auth_password(
        &mut self,
        user: &str,
        password: &str,
    ) -> Result<server::Auth, Self::Error> {
        Ok(if user == "test" && password == self.password {
            server::Auth::Accept
        } else {
            server::Auth::reject()
        })
    }
    async fn auth_publickey_offered(
        &mut self,
        user: &str,
        offer: server::PublicKeyOffer<'_>,
    ) -> Result<server::Auth, Self::Error> {
        Ok(if self.accepts_key(user, offer.public_key) {
            server::Auth::Accept
        } else {
            server::Auth::reject()
        })
    }
    async fn auth_publickey(
        &mut self,
        user: &str,
        key: server::VerifiedPublicKey<'_>,
    ) -> Result<server::Auth, Self::Error> {
        Ok(if self.accepts_key(user, key.public_key) {
            server::Auth::Accept
        } else {
            server::Auth::reject()
        })
    }
    async fn pty_request(
        &mut self,
        channel: ChannelId,
        _term: &str,
        _cols: u32,
        _rows: u32,
        _width: u32,
        _height: u32,
        _modes: &[(russh::Pty, u32)],
        session: &mut server::Session,
    ) -> Result<(), Self::Error> {
        session.channel_success(channel)?;
        Ok(())
    }
    async fn shell_request(
        &mut self,
        channel: ChannelId,
        session: &mut server::Session,
    ) -> Result<(), Self::Error> {
        session.channel_success(channel)?;
        session.data(channel, b"ordinary-login-shell".to_vec())?;
        Ok(())
    }
    async fn channel_open_session(
        &mut self,
        _channel: Channel<server::Msg>,
        reply: server::ChannelOpenHandle,
        _session: &mut server::Session,
    ) -> Result<(), Self::Error> {
        reply.accept().await;
        Ok(())
    }
    async fn channel_open_direct_tcpip(
        &mut self,
        channel: Channel<server::Msg>,
        host: &str,
        port: u32,
        _origin: &str,
        _origin_port: u32,
        reply: server::ChannelOpenHandle,
        _session: &mut server::Session,
    ) -> Result<(), Self::Error> {
        assert_eq!(host, "private.machine.invalid");
        assert_eq!(port, 2200);
        let mut target = TcpStream::connect(("127.0.0.1", self.target.unwrap()))
            .await
            .unwrap();
        reply.accept().await;
        tokio::spawn(async move {
            let _ = tokio::io::copy_bidirectional(&mut channel.into_stream(), &mut target).await;
        });
        Ok(())
    }
    async fn exec_request(
        &mut self,
        channel: ChannelId,
        data: &[u8],
        session: &mut server::Session,
    ) -> Result<(), Self::Error> {
        session.channel_success(channel)?;
        if let Some(install) = &mut self.key_install {
            if std::str::from_utf8(data)
                .unwrap()
                .contains("exec /bin/sh -c")
            {
                install.pending = Some(channel);
                return Ok(());
            }
        }
        session.data(channel, b"through-registered-gateway\n".to_vec())?;
        session.exit_status_request(channel, 0)?;
        session.eof(channel)?;
        session.close(channel)?;
        Ok(())
    }
    async fn data(
        &mut self,
        channel: ChannelId,
        data: &[u8],
        _session: &mut server::Session,
    ) -> Result<(), Self::Error> {
        if let Some(install) = self
            .key_install
            .as_mut()
            .filter(|install| install.pending == Some(channel))
        {
            install.stdin.extend_from_slice(data);
        }
        Ok(())
    }

    async fn channel_eof(
        &mut self,
        channel: ChannelId,
        session: &mut server::Session,
    ) -> Result<(), Self::Error> {
        if let Some(install) = self
            .key_install
            .as_mut()
            .filter(|install| install.pending == Some(channel))
        {
            use tokio::io::AsyncWriteExt;
            let mut process = tokio::process::Command::new("/bin/sh")
                .arg("-c")
                .arg(include_str!("../ssh/authorized-key.sh"))
                .env("HOME", &install.home)
                .stdin(std::process::Stdio::piped())
                .spawn()
                .unwrap();
            process
                .stdin
                .take()
                .unwrap()
                .write_all(&install.stdin)
                .await
                .unwrap();
            session.exit_status_request(
                channel,
                process.wait().await.unwrap().code().unwrap() as u32,
            )?;
            session.eof(channel)?;
            session.close(channel)?;
        }
        Ok(())
    }
}
async fn server(fixture: Fixture, seed: u8) -> (u16, String, tokio::task::JoinHandle<()>) {
    let key = russh::keys::PrivateKey::from(
        russh::keys::ssh_key::private::Ed25519Keypair::from_seed(&[seed; 32]),
    );
    let fingerprint = key
        .public_key()
        .fingerprint(russh::keys::HashAlg::Sha256)
        .to_string();
    let config = Arc::new(server::Config {
        keys: vec![key],
        auth_rejection_time: std::time::Duration::ZERO,
        ..Default::default()
    });
    let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let task = tokio::spawn(async move {
        while let Ok((stream, _)) = listener.accept().await {
            let config = config.clone();
            let fixture = fixture.clone();
            tokio::spawn(async move {
                if let Ok(session) = server::run_stream(config, stream, fixture).await {
                    let _ = session.await;
                }
            });
        }
    });
    (port, fingerprint, task)
}
fn login(password: &str) -> Login {
    Login::Password {
        password: password.into(),
    }
}
#[tokio::test]
async fn registered_gateway_tunnels_authenticates_and_pins_the_target_independently() {
    let (target_port, target_pin, target_task) = server(
        Fixture {
            password: "target-password",
            target: None,
            public_key: None,
            key_install: None,
        },
        31,
    )
    .await;
    let (gateway_port, gateway_pin, gateway_task) = server(
        Fixture {
            password: "gateway-password",
            target: Some(target_port),
            public_key: None,
            key_install: None,
        },
        32,
    )
    .await;
    let gateway = Machine::new(
        "127.0.0.1".into(),
        gateway_port,
        "test".into(),
        login("gateway-password"),
        Some(gateway_pin),
    )
    .unwrap();
    let make = |pin| {
        Machine::new(
            "private.machine.invalid".into(),
            2200,
            "test".into(),
            login("target-password"),
            pin,
        )
        .unwrap()
        .with_gateway(Some(gateway.clone()))
        .unwrap()
    };
    let untrusted = make(None).verify_host().await;
    assert!(
        matches!(untrusted,Err(SshError::HostKey{fingerprint,changed:false}) if fingerprint==target_pin)
    );
    let wrong = make(Some("SHA256:wrong".into())).verify_host().await;
    assert!(matches!(
        wrong,
        Err(SshError::HostKey { changed: true, .. })
    ));
    let target = make(Some(target_pin));
    assert_eq!(
        target
            .capture("printf ignored".into())
            .await
            .unwrap()
            .trim(),
        "through-registered-gateway"
    );
    let id = "codex-11111111-1111-4111-8111-111111111111";
    let restricted = |error: Option<SshError>| {
        assert!(matches!(error, Some(SshError::Message { message })
        if message == "组内机器仅支持临时终端和作为 Tied 远程主机。"))
    };
    restricted(
        target
            .create(crate::ssh::Agent::Codex, String::new())
            .await
            .err(),
    );
    restricted(target.resume_exited_session(id, None).await.err());
    restricted(target.attach(id, 80, 24, true).await.err());
    restricted(target.attach(id, 80, 24, false).await.err());
    restricted(target.session_terminal_state(id).await.err());
    restricted(
        target
            .temporary_terminal(80, 24, Some(crate::ssh::Agent::Codex), None)
            .await
            .err(),
    );
    restricted(
        target
            .tied_exchange(
                "11111111-1111-4111-8111-111111111111",
                "read",
                serde_json::json!({}),
            )
            .await
            .err(),
    );
    assert!(target.sessions().await.unwrap().sessions.is_empty());
    let mut shell = target.temporary_terminal(80, 24, None, None).await.unwrap();
    let output = tokio::time::timeout(std::time::Duration::from_secs(2), shell.receive())
        .await
        .unwrap();
    assert!(
        matches!(output, Some(russh::ChannelMsg::Data { data }) if data.as_ref() == b"ordinary-login-shell")
    );
    shell.close().await;
    assert!(Machine::new(
        "127.0.0.1".into(),
        gateway_port,
        "test".into(),
        login("x"),
        None
    )
    .unwrap()
    .with_gateway(Some(gateway))
    .is_err());
    assert!(Machine::new(
        "example.invalid".into(),
        22,
        "test".into(),
        login("x"),
        None
    )
    .unwrap()
    .with_gateway(Some(Machine::local()))
    .is_err());
    target_task.abort();
    gateway_task.abort();
}

#[cfg(target_os = "macos")]
#[tokio::test]
async fn keyless_uses_an_explicit_file_or_real_ssh_agent_after_connect_and_reconnect() {
    use std::os::unix::fs::PermissionsExt;
    use std::path::Path;
    use std::process::Stdio;
    use tokio::process::Command;

    let dir = tempfile::tempdir_in("/tmp").unwrap();
    let identity = dir.path().join("id_fixture");
    let socket = dir.path().join("agent");
    let key = russh::keys::PrivateKey::from(
        russh::keys::ssh_key::private::Ed25519Keypair::from_seed(&[35; 32]),
    );
    std::fs::write(
        &identity,
        key.to_openssh(russh::keys::ssh_key::LineEnding::LF)
            .unwrap()
            .as_bytes(),
    )
    .unwrap();
    std::fs::set_permissions(&identity, std::fs::Permissions::from_mode(0o600)).unwrap();
    let public = identity.with_extension("pub");
    key.public_key().write_openssh_file(&public).unwrap();
    let (port, pin, task) = server(
        Fixture {
            password: "not used",
            target: None,
            public_key: Some(key.public_key().clone()),
            key_install: None,
        },
        36,
    )
    .await;
    let make = |identity_file: Option<&Path>, expected| {
        Machine::new(
            "127.0.0.1".into(),
            port,
            "test".into(),
            Login::Keyless {
                identity_file: identity_file.map(|path| path.to_str().unwrap().into()),
            },
            expected,
        )
        .unwrap()
    };
    assert!(
        matches!(make(Some(&identity), None).capture("test".into()).await,
        Err(SshError::HostKey { changed: false, fingerprint }) if fingerprint == pin)
    );
    assert!(matches!(
        make(Some(&identity), Some("SHA256:wrong".into()))
            .capture("test".into())
            .await,
        Err(SshError::HostKey { changed: true, .. })
    ));
    assert!(make(Some(&identity), Some(pin.clone()))
        .capture("test".into())
        .await
        .is_ok());
    let mut agent = Command::new("/usr/bin/ssh-agent")
        .args(["-D", "-a"])
        .arg(&socket)
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .spawn()
        .unwrap();
    tokio::time::timeout(std::time::Duration::from_secs(3), async {
        while !socket.exists() {
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }
    })
    .await
    .unwrap();
    assert!(Command::new("/usr/bin/ssh-add")
        .arg(&identity)
        .env("SSH_AUTH_SOCK", &socket)
        .output()
        .await
        .unwrap()
        .status
        .success());
    std::fs::remove_file(identity).unwrap();
    for configured in [None, Some(public.as_path())] {
        let login = Login::Keyless {
            identity_file: configured.map(|path| path.to_string_lossy().into_owned()),
        };
        let remembered = serde_json::to_vec(&login).unwrap();
        for _ in 0..2 {
            let saved = serde_json::from_slice(&remembered).unwrap();
            let machine = Machine::new(
                "127.0.0.1".into(),
                port,
                "test".into(),
                saved,
                Some(pin.clone()),
            )
            .unwrap()
            .with_test_agent_socket(socket.clone());
            let result = machine.capture("test".into()).await;
            assert!(result.is_ok(), "{configured:?}: {result:?}");
        }
    }
    let _ = agent.kill().await;
    task.abort();
}

#[test]
fn only_direct_children_become_automatic_tied_hosts_without_credentials() {
    let source = crate::credentials::account("entry", 22, "dev");
    let profiles = vec![
        serde_json::json!({"host":"fd00::2","port":"2200","username":"worker","name":"GPU box","gatewayId":source,
            "proxyJump":"blocked-hop","sshAlias":"local-alias","password":"isolated secret","remembered":true}),
        serde_json::json!({"host":"other","port":"22","username":"dev","gatewayId":"elsewhere"}),
    ];
    let mut read = serde_json::json!({});
    super::augment_tied_read(&profiles, &source, "read", &mut read);
    assert_eq!(
        read["groupHosts"],
        serde_json::json!([
            {"name":"GPU-box","destination":"worker@[fd00::2]","port":2200,"jump":null,"note":""}
        ])
    );
    super::augment_tied_read(&[], &source, "read", &mut read);
    assert_eq!(read["groupHosts"], serde_json::json!([]));
}

#[tokio::test]
async fn password_installs_one_public_key_only_after_host_verification_and_confirms_fresh_login() {
    let home = tempfile::tempdir().unwrap();
    let file = home.path().join("fixture_key");
    let output = tokio::process::Command::new("ssh-keygen")
        .args(["-q", "-t", "rsa", "-b", "2048", "-N", "", "-f"])
        .arg(&file)
        .output()
        .await
        .unwrap();
    assert!(output.status.success());
    let key = russh::keys::load_secret_key(&file, None).unwrap();
    let public = key
        .public_key()
        .to_openssh()
        .unwrap()
        .split_whitespace()
        .take(2)
        .collect::<Vec<_>>()
        .join(" ");
    let ssh = home.path().join(".ssh");
    std::fs::create_dir(&ssh).unwrap();
    let authorized = ssh.join("authorized_keys");
    std::fs::write(&authorized, "# preserve previous content without a newline").unwrap();
    let (port, pin, task) = server(
        Fixture {
            password: "fixture-password",
            target: None,
            public_key: Some(key.public_key().clone()),
            key_install: Some(KeyInstall {
                home: home.path().to_owned(),
                pending: None,
                stdin: Vec::new(),
            }),
        },
        88,
    )
    .await;
    let machine = |pin| {
        Machine::new(
            "127.0.0.1".into(),
            port,
            "test".into(),
            login("fixture-password"),
            pin,
        )
        .unwrap()
    };
    let identity = file.to_str().unwrap().to_owned();
    assert!(matches!(
        machine(Some("SHA256:bad".into()))
            .install_fixture_key(identity.clone(), &public)
            .await,
        Err(SshError::HostKey { changed: true, .. })
    ));
    assert_eq!(
        std::fs::read_to_string(&authorized).unwrap(),
        "# preserve previous content without a newline"
    );
    for _ in 0..2 {
        let (confirmed, remembered) = machine(Some(pin.clone()))
            .install_fixture_key(identity.clone(), &public)
            .await
            .unwrap();
        assert!(
            matches!(remembered, Login::Keyless { identity_file: Some(path) } if path == identity)
        );
        confirmed.verify_login().await.unwrap();
    }
    assert_eq!(
        std::fs::read_to_string(&authorized).unwrap(),
        format!("# preserve previous content without a newline\n{public}\n")
    );
    task.abort();
}
