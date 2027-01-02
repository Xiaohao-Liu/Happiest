use super::*;

pub(super) fn project(web: Web, user: &str, id: &str) -> Arc<Project> {
    Arc::new(Project {
        reviews: Default::default(),
        realtime: Default::default(),
        snapshot: Default::default(),
        web,
        user: user.into(),
        id: id.into(),
        compile: Default::default(),
        cancel: tokio::sync::watch::channel(0).0,
    })
}

pub(super) fn grant() -> Grant {
    Grant {
        feedback: Default::default(),
        binding: Binding {
            grant_id: uuid::Uuid::new_v4(),
            account: "fixture".into(),
            project: "paper".into(),
            name: "Paper".into(),
            writable: false,
            live: false,
            url: "https://example.invalid/project/paper".into(),
        },
        project: project(
            Web::new("https://example.invalid/", "fixture=cookie").unwrap(),
            "fixture",
            "paper",
        ),
        open: Arc::new(AtomicBool::new(true)),
        pane: 4444,
    }
}

#[test]
fn grant_revocation_rejects_held_capabilities_and_fresh_lookups() {
    let service = Overleaf::default();
    assert!(service.grant("first").is_err());
    service.insert("first".into(), grant());
    let held = service.grant("first").unwrap();
    assert!(service.grant("other").is_err());
    let mut other = grant();
    other.project = held.project.clone();
    service.insert("other".into(), other);
    let shared_project = service.grant("other").unwrap();
    service.revoke("first");
    assert!(held.check().is_err());
    assert!(service.grant("first").is_err());
    assert!(shared_project.check().is_ok());
    assert!(service.grant("other").is_ok());
    service.remove_account("fixture");
    assert!(shared_project.check().is_err());
    assert!(service.grant("other").is_err());
}

#[test]
fn version_and_path_validation_refuses_credentials_and_traversal() {
    for path in [
        "",
        "abc//x",
        "../secret",
        "/etc/passwd",
        "folder/.git/config",
        "a\\b",
    ] {
        assert!(valid_path(path).is_err(), "{path}");
    }
    assert!(valid_path("appendix/中文.tex").is_ok());
    assert!(online::server_url("https://name:password@example.org/").is_err());
    assert!(online::server_url("https://example.org/path").is_err());
    assert!(online::server_url("http://example.org/").is_err());
    assert_eq!(
        online::server_url("https://Overleaf.com").unwrap().as_str(),
        "https://www.overleaf.com/"
    );
}

pub(super) fn source_zip(files: &[(&str, &str)]) -> Vec<u8> {
    zip_files(
        files
            .iter()
            .map(|(path, content)| (*path, content.as_bytes())),
    )
}

fn zip_files<'a>(files: impl IntoIterator<Item = (&'a str, &'a [u8])>) -> Vec<u8> {
    use std::io::Write;
    let mut archive = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    for (path, content) in files {
        if path.ends_with('/') {
            archive
                .add_directory(path.to_owned(), zip::write::SimpleFileOptions::default())
                .unwrap();
            continue;
        }
        archive
            .start_file(path.to_owned(), zip::write::SimpleFileOptions::default())
            .unwrap();
        archive.write_all(content).unwrap();
    }
    archive.finish().unwrap().into_inner()
}

#[test]
fn deletion_fingerprint_tracks_target_bytes_only() {
    let archive = |text, unrelated| {
        snapshot::Snapshot::parse(source_zip(&[
            ("assets/sample.tex", text),
            ("elsewhere.tex", unrelated),
        ]))
        .unwrap()
    };
    let target = &["assets/sample.tex"];
    let before = archive("old", "one").contents_revision(target).unwrap();
    assert_eq!(
        before,
        archive("old", "two").contents_revision(target).unwrap()
    );
    assert_ne!(
        before,
        archive("new", "one").contents_revision(target).unwrap()
    );
    assert!(archive("old", "two")
        .contents_revision(&["assets/missing.tex"])
        .is_err());
}

#[tokio::test]
async fn project_file_preview_requires_access_and_matching_binary_content() {
    let grant = grant();
    let png = b"\x89PNG\r\n\x1a\nfixture";
    let pdf = b"%PDF-1.7\nfixture";
    let files: &[(&str, &[u8])] = &[
        ("figures/chart.PNG", png),
        ("figures/paper.pdf", pdf),
        ("figures/wrong.png", pdf),
        ("figures/empty.png/", b""),
        ("note.txt", b"Text"),
    ];
    *grant.project.snapshot.lock().await =
        Some(snapshot::Snapshot::parse(zip_files(files.iter().copied())).unwrap());
    assert_eq!(
        preview_file(&grant, "figures/chart.PNG").await.unwrap(),
        json!(STANDARD.encode(png))
    );
    assert_eq!(
        preview_file(&grant, "figures/paper.pdf").await.unwrap(),
        json!(STANDARD.encode(pdf))
    );
    for path in [
        "../chart.PNG",
        "note.txt",
        "figures/wrong.png",
        "figures/empty.png",
        "figures/gone.pdf",
    ] {
        assert!(preview_file(&grant, path).await.is_err(), "{path}");
    }
    grant.open.store(false, Ordering::Release);
    assert!(preview_file(&grant, "figures/chart.PNG").await.is_err());
}

#[tokio::test]
async fn cookie_snapshot_reads_source_and_denies_the_write_path() {
    let files = [
        ("main.tex", "Cookie source"),
        ("refs.bib", "References"),
        ("../outside.tex", "Ignore"),
    ];
    let source = snapshot::Snapshot::parse(source_zip(&files)).unwrap();
    let reversed = snapshot::Snapshot::parse(source_zip(&[files[2], files[1], files[0]])).unwrap();
    assert_eq!(source.version, reversed.version);
    assert_eq!(source.files().len(), 2);
    let grant = grant();
    *grant.project.snapshot.lock().await = Some(source);
    assert_eq!(
        read(&grant, "main.tex".into()).await.unwrap()["text"],
        "Cookie source"
    );
    assert!(read(&grant, "../outside.tex".into()).await.is_err());
    let tree = tree(&grant).await.unwrap();
    assert_eq!(tree["files"].as_array().unwrap().len(), 2);
    let denied = review::propose(
        &grant,
        "fixture",
        "test".into(),
        tree["version"].as_str().unwrap().into(),
        review::Edit::Replace {
            path: "main.tex".into(),
            text: "Unreviewed".into(),
        },
        "Description".into(),
    )
    .await;
    assert!(denied.unwrap_err().contains("Reconnect"));
    let connect = serde_json::from_value::<Ui>(json!({
        "kind":"connect", "server":"https://www.overleaf.com/", "label":"Fixture", "cookie":"test=cookie"
    })).unwrap();
    assert!(matches!(connect, Ui::Connect { .. }));
}

#[test]
fn cookie_archive_preserves_nested_and_explicit_empty_folders() {
    let source = source_zip(&[
        ("./", ""),
        ("./chapters/", ""),
        ("./chapters/appendix/", ""),
        ("./chapters/main.tex", "Text"),
        (".latexmkrc", "Config"),
        (".git/hooks/checkout", "Never expose"),
    ]);
    let mut snapshot = snapshot::Snapshot::parse(source).unwrap();
    let entries: Vec<_> = snapshot
        .files()
        .iter()
        .map(|entry| (entry.path.clone(), entry.directory))
        .collect();
    assert_eq!(
        entries,
        [
            (".latexmkrc".into(), false),
            ("chapters".into(), true),
            ("chapters/appendix".into(), true),
            ("chapters/main.tex".into(), false)
        ]
    );
    assert_eq!(snapshot.read(".latexmkrc").unwrap(), "Config");
    assert_eq!(snapshot.read("chapters/main.tex").unwrap(), "Text");
    assert!(snapshot.read(".git/hooks/checkout").is_err());
}
