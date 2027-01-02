use super::{CompileState, Grant, Result, STANDARD};
use base64::Engine;
use std::path::PathBuf;
use tauri::{AppHandle, Manager, Webview};
use tauri_plugin_dialog::DialogExt;

fn preview_bytes(build: &CompileState, revision: &str) -> Result<Vec<u8>> {
    if build.pdf_revision.as_deref() != Some(revision) {
        return Err("The preview changed. Download the displayed PDF again.".into());
    }
    let pdf = build
        .pdf
        .as_deref()
        .ok_or("No PDF is available to download.")?;
    STANDARD
        .decode(pdf)
        .map_err(|_| "Could not read the compiled PDF.".into())
}

pub(crate) fn filename(name: &str) -> String {
    let stem: String = name
        .chars()
        .take(60)
        .map(|c| {
            if c.is_control() || matches!(c, '/' | '\\' | ':') {
                '-'
            } else {
                c
            }
        })
        .collect();
    let stem = stem.trim_matches(|c: char| c.is_whitespace() || c == '.');
    if stem.is_empty() {
        "Overleaf.pdf".into()
    } else if stem.to_ascii_lowercase().ends_with(".pdf") {
        stem.into()
    } else {
        format!("{stem}.pdf")
    }
}

pub(super) async fn save(
    app: &AppHandle,
    webview: &Webview,
    grant: &Grant,
    session: &str,
    revision: &str,
) -> Result<bool> {
    let bytes = preview_bytes(&*grant.project.compile.lock().await, revision)?;
    let directory = crate::ssh::Machine::local()
        .session_directory(session)
        .await
        .ok()
        .map(PathBuf::from);
    let start = match directory {
        Some(path)
            if tokio::fs::metadata(&path)
                .await
                .is_ok_and(|meta| meta.is_dir()) =>
        {
            Some(path)
        }
        _ => app.path().download_dir().ok(),
    };
    grant.check()?;
    let mut dialog = app
        .dialog()
        .file()
        .set_parent(&webview.window())
        .set_title("Save Overleaf PDF")
        .set_file_name(filename(&grant.binding.name))
        .add_filter("PDF", &["pdf"]);
    if let Some(path) = start {
        dialog = dialog.set_directory(path);
    }
    let (send, receive) = tokio::sync::oneshot::channel();
    dialog.save_file(move |choice| {
        let _ = send.send(choice);
    });
    let Some(path) = receive.await.map_err(|_| "The save dialog closed.")? else {
        return Ok(false);
    };
    let path = path
        .into_path()
        .map_err(|error| format!("Invalid save location: {error}"))?;
    grant.check()?;
    crate::remote_files::save_download(bytes.as_slice(), &path).await?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn export_uses_the_displayed_pdf_even_if_the_last_compile_failed() {
        let original = b"%PDF-1.7\ncompiled bytes";
        let build = CompileState {
            pdf_revision: Some("displayed".into()),
            pdf: Some(STANDARD.encode(original)),
            error: Some("Newest compile failed".into()),
            ..Default::default()
        };
        assert_eq!(preview_bytes(&build, "displayed").unwrap(), original);
        assert!(preview_bytes(&build, "superseded").is_err());
        assert_eq!(filename("../paper/结果"), "-paper-结果.pdf");
        assert_eq!(filename("Paper.PDF"), "Paper.PDF");
        assert_eq!(filename("..."), "Overleaf.pdf");
        let folder = tempfile::tempdir().unwrap();
        let destination = folder.path().join(filename("论文"));
        let bytes = preview_bytes(&build, "displayed").unwrap();
        crate::remote_files::save_download(bytes.as_slice(), &destination)
            .await
            .unwrap();
        assert_eq!(tokio::fs::read(destination).await.unwrap(), original);
    }
}
