use super::{valid_path, FileEntry, Result, MAX_FILE, MAX_PREVIEW};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeMap,
    io::{Cursor, Read},
    time::{Duration, Instant},
};
use zip::ZipArchive;

const MAX_ARCHIVE: usize = 64 * 1024 * 1024;
const MAX_ENTRIES: usize = 2500;
const MAX_UNCOMPRESSED: u64 = 256 * 1024 * 1024;

struct Entry {
    index: usize,
    metadata: FileEntry,
}

pub struct Snapshot {
    archive: ZipArchive<Cursor<Vec<u8>>>,
    files: BTreeMap<String, Entry>,
    pub version: String,
    received: Instant,
}

impl Snapshot {
    pub fn parse(bytes: Vec<u8>) -> Result<Self> {
        let mut archive =
            ZipArchive::new(Cursor::new(bytes)).map_err(|_| "Invalid Overleaf project archive.")?;
        if archive.len() > MAX_ENTRIES {
            return Err("Overleaf project contains too many files.".into());
        }
        let mut files = BTreeMap::new();
        let mut uncompressed: u64 = 0;
        for index in 0..archive.len() {
            let file = archive
                .by_index(index)
                .map_err(|_| "Could not read an Overleaf archive entry.")?;
            let directory = file.is_dir();
            let mut path = file.name();
            while let Some(relative) = path.strip_prefix("./") {
                path = relative;
            }
            let path = if directory {
                path.trim_end_matches('/')
            } else {
                path
            };
            if file.is_symlink() || file.enclosed_name().is_none() || valid_path(path).is_err() {
                continue;
            }
            uncompressed = uncompressed.saturating_add(file.size());
            if uncompressed > MAX_UNCOMPRESSED {
                return Err("Overleaf archive exceeds the unpacked size limit.".into());
            }
            let text = !directory
                && file.size() <= MAX_FILE as u64
                && (path.rsplit('/').next() == Some(".latexmkrc")
                    || path.rsplit('.').next().is_some_and(|ext| {
                        matches!(
                            ext.to_ascii_lowercase().as_str(),
                            "tex"
                                | "bib"
                                | "cls"
                                | "sty"
                                | "txt"
                                | "md"
                                | "bst"
                                | "tikz"
                                | "ltx"
                                | "latex"
                                | "csv"
                                | "json"
                                | "cfg"
                                | "def"
                                | "bbl"
                                | "latexmkrc"
                                | "texi"
                                | "xml"
                                | "yaml"
                                | "yml"
                                | "lua"
                                | "py"
                                | "r"
                                | "jl"
                                | "svg"
                        )
                    }));
            let metadata = FileEntry {
                path: path.into(),
                text,
                directory,
                blob: format!("{:08x}:{}", file.crc32(), file.size()),
                incomplete: false,
            };
            if files
                .insert(path.to_owned(), Entry { index, metadata })
                .is_some()
            {
                return Err("Duplicate paths in Overleaf project archive.".into());
            }
        }
        // ZIP timestamps and entry order change independently of source files.
        let mut manifest = Sha256::new();
        for (path, entry) in &files {
            manifest.update(path.as_bytes());
            manifest.update([0]);
            manifest.update([u8::from(entry.metadata.directory)]);
            manifest.update(entry.metadata.blob.as_bytes());
            manifest.update([0]);
        }
        let version = format!("{:x}", manifest.finalize());
        Ok(Self {
            archive,
            files,
            version,
            received: Instant::now(),
        })
    }

    pub fn fresh(&self) -> bool {
        self.received.elapsed() < Duration::from_secs(30)
    }

    pub fn files(&self) -> Vec<&FileEntry> {
        self.files.values().map(|entry| &entry.metadata).collect()
    }

    pub fn read(&mut self, path: &str) -> Result<String> {
        let entry = self
            .files
            .get(path)
            .filter(|entry| entry.metadata.text)
            .ok_or("No readable text file at this Overleaf path.")?;
        let bytes = self.read_entry(entry.index, MAX_FILE)?;
        String::from_utf8(bytes)
            .map_err(|_| "Only UTF-8 project files can be opened as text.".into())
    }

    pub(super) fn preview(&mut self, path: &str) -> Result<Vec<u8>> {
        let entry = self
            .files
            .get(path)
            .filter(|entry| !entry.metadata.directory)
            .ok_or("This file is unavailable in the Overleaf project.")?;
        self.read_entry(entry.index, MAX_PREVIEW)
    }

    pub(super) fn contents_revision(&mut self, paths: &[&str]) -> Result<[u8; 32]> {
        let mut digest = Sha256::new();
        let mut chunk = [0; 16384];
        for path in paths {
            let entry = self
                .files
                .get(*path)
                .filter(|entry| !entry.metadata.directory)
                .ok_or("The Overleaf archive is missing a file in the deletion target.")?;
            let mut file = self
                .archive
                .by_index(entry.index)
                .map_err(|_| "Could not open a file in the deletion target.")?;
            let size = file.size();
            digest.update(size.to_be_bytes());
            let mut remaining = size;
            loop {
                let count = file
                    .read(&mut chunk)
                    .map_err(|_| "Could not verify the deletion target.")?;
                if count == 0 {
                    break;
                }
                remaining = remaining
                    .checked_sub(count as u64)
                    .ok_or("The Overleaf archive has an invalid file size.")?;
                digest.update(&chunk[..count]);
            }
            if remaining != 0 {
                return Err("The Overleaf archive has an invalid file size.".into());
            }
        }
        Ok(digest.finalize().into())
    }

    fn read_entry(&mut self, index: usize, limit: usize) -> Result<Vec<u8>> {
        let mut file = self
            .archive
            .by_index(index)
            .map_err(|_| "Could not open the archived source file.")?;
        if file.size() > limit as u64 {
            return Err("Overleaf file exceeds the size limit.".into());
        }
        let mut bytes = Vec::new();
        file.by_ref()
            .take(limit as u64 + 1)
            .read_to_end(&mut bytes)
            .map_err(|_| "Could not read the archived source file.")?;
        if bytes.len() > limit {
            return Err("Overleaf file exceeds the size limit.".into());
        }
        Ok(bytes)
    }
}

pub const DOWNLOAD_LIMIT: usize = MAX_ARCHIVE;
