use std::{
    collections::HashSet,
    io::{self, Read, Seek, Write},
};
use zip::{write::SimpleFileOptions, CompressionMethod, ZipWriter};

use crate::project_archive::portable_name;

const ATTACHMENT_LIMIT: u64 = 32 * 1024 * 1024;
const TEXT_LIMIT: u64 = 64 * 1024 * 1024;
const TOTAL_LIMIT: u64 = 256 * 1024 * 1024;
const ENTRY_LIMIT: usize = 20_000;

fn error(error: impl std::fmt::Display) -> String {
    error.to_string()
}

pub(crate) fn entry_path(path: &str) -> bool {
    path.len() <= 1024 && path.split('/').all(portable_name)
}

pub fn pack<R: Read>(
    destination: impl Write + Seek,
    files: Vec<(String, String)>,
    attachments: Vec<(String, String)>,
    mut open_attachment: impl FnMut(&str) -> Result<R, String>,
) -> Result<(), String> {
    let text_bytes = files
        .iter()
        .map(|(_, content)| content.len() as u64)
        .sum::<u64>();
    if files.len().saturating_add(attachments.len()) > ENTRY_LIMIT || text_bytes > TEXT_LIMIT {
        return Err("The archive exceeds 20,000 entries or 64 MiB of generated files.".into());
    }
    let mut remaining = TOTAL_LIMIT - text_bytes;
    let mut zip = ZipWriter::new(destination);
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
    let mut paths = HashSet::new();
    for (path, content) in files {
        if !entry_path(&path) || !paths.insert(path.to_lowercase()) {
            return Err(format!("Invalid or duplicate archive entry: {path}"));
        }
        zip.start_file(path, options).map_err(error)?;
        zip.write_all(content.as_bytes()).map_err(error)?;
    }
    for (source, path) in attachments {
        if !entry_path(&path) || !paths.insert(path.to_lowercase()) {
            return Err(format!("Invalid or duplicate archive entry: {path}"));
        }
        let limit = remaining.min(ATTACHMENT_LIMIT);
        let attachment = open_attachment(&source)
            .map_err(|err| format!("Could not include “{source}”. {err}"))?;
        zip.start_file(path, options).map_err(error)?;
        let bytes = io::copy(&mut attachment.take(limit + 1), &mut zip).map_err(error)?;
        if bytes > limit {
            return Err(format!(
                "Including “{source}” exceeds the 32 MiB attachment or 256 MiB archive limit."
            ));
        }
        remaining -= bytes;
    }
    zip.finish().map_err(error)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    #[test]
    fn exports_only_the_reviewed_pages_and_images() {
        let mut zip = Cursor::new(Vec::new());
        pack(
            &mut zip,
            vec![
                ("index.html".into(), "Homepage".into()),
                ("notes/a-123.html".into(), "Note".into()),
            ],
            vec![("photos/猫.png".into(), "images/cat-123.png".into())],
            |path| {
                assert_eq!(path, "photos/猫.png");
                Ok(&b"image bytes"[..])
            },
        )
        .unwrap();
        let mut zip = zip::ZipArchive::new(zip).unwrap();
        assert_eq!(zip.len(), 3);
        let mut entry = Vec::new();
        zip.by_name("images/cat-123.png")
            .unwrap()
            .read_to_end(&mut entry)
            .unwrap();
        assert_eq!(entry, b"image bytes");
        assert_eq!(zip.by_name("notes/a-123.html").unwrap().size(), 4);
    }

    #[test]
    fn rejects_traversal_and_duplicate_entries_before_export() {
        for invalid in ["notes/../private.html", "index.html", "notes/CON.html"] {
            let result = pack(
                Cursor::new(Vec::new()),
                vec![
                    ("index.html".into(), "Homepage".into()),
                    (invalid.into(), String::new()),
                ],
                vec![],
                |_| -> Result<io::Empty, String> { panic!("No image should be opened") },
            );
            assert!(result.is_err(), "{invalid}");
        }
    }
}
