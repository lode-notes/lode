use super::{error, mounts, native_helpers::official_session, Permission, Result};
use cap_std::fs::Dir;
use rusqlite::{params, Connection, OpenFlags, OptionalExtension};
use serde::Serialize;
use std::{path::Path, time::Duration};
use tauri::{ipc::Response, WebviewWindow};
use uuid::Uuid;

const PLUGIN: &str = "lode-tools.ebook-reader";
const BOOK_LIMIT: usize = 64 * 1024 * 1024;
const CATALOG_LIMIT: usize = 50_000;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Book {
    id: i64,
    uuid: Option<Uuid>,
    title: String,
    authors: String,
    series: Option<String>,
    tags: String,
    has_epub: bool,
}

#[derive(Serialize)]
pub struct Catalog {
    books: Vec<Book>,
    truncated: bool,
}

fn library(window: &WebviewWindow, token: &str, mount: Uuid) -> Result<(Connection, Dir)> {
    let identity = official_session(window, token, PLUGIN)?;
    if !identity
        .project_grants
        .contains(&Permission::AttachmentRead)
    {
        return Err("Ebook Reader needs attachment read access.".into());
    }
    let (path, dir) = mounts::open_read_mount(window, token, mount)?;
    let database = open_catalog(&path, &dir)?;
    Ok((database, dir))
}

fn open_catalog(path: &Path, dir: &Dir) -> Result<Connection> {
    if !dir
        .symlink_metadata("metadata.db")
        .is_ok_and(|entry| entry.is_file())
    {
        return Err(
            "Choose a Calibre library folder containing a regular metadata.db file.".into(),
        );
    }
    let db = Connection::open_with_flags(
        path.join("metadata.db"),
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NOFOLLOW,
    )
    .map_err(error)?;
    db.pragma_update(None, "trusted_schema", false)
        .map_err(error)?;
    db.busy_timeout(Duration::from_secs(2)).map_err(error)?;
    Ok(db)
}

fn catalog(db: &Connection) -> Result<Catalog> {
    let mut statement = db
        .prepare(
            "SELECT b.id, b.uuid, substr(b.title, 1, 512),
                COALESCE((SELECT substr(group_concat(a.name, ', '), 1, 512)
                    FROM books_authors_link l JOIN authors a ON a.id = l.author
                    WHERE l.book = b.id), ''),
                substr(s.name, 1, 256),
                COALESCE((SELECT substr(group_concat(t.name, ', '), 1, 512)
                    FROM books_tags_link l JOIN tags t ON t.id = l.tag
                    WHERE l.book = b.id), ''),
                EXISTS(SELECT 1 FROM data d WHERE d.book = b.id AND d.format = 'EPUB')
         FROM books b
         LEFT JOIN books_series_link bs ON bs.book = b.id
         LEFT JOIN series s ON s.id = bs.series
         ORDER BY b.title COLLATE NOCASE, b.id
         LIMIT ?1",
        )
        .map_err(error)?;
    let books = statement
        .query_map([CATALOG_LIMIT as i64 + 1], |row| {
            Ok(Book {
                id: row.get(0)?,
                uuid: book_uuid(row.get(1)?),
                title: row.get(2)?,
                authors: row.get(3)?,
                series: row.get(4)?,
                tags: row.get(5)?,
                has_epub: row.get(6)?,
            })
        })
        .map_err(error)?;
    let mut books = books.collect::<rusqlite::Result<Vec<_>>>().map_err(error)?;
    let truncated = books.len() > CATALOG_LIMIT;
    books.truncate(CATALOG_LIMIT);
    Ok(Catalog { books, truncated })
}

fn book_uuid(value: Option<String>) -> Option<Uuid> {
    value.and_then(|value| Uuid::parse_str(&value).ok())
}

fn epub(db: &Connection, dir: Dir, id: i64, uuid: Option<Uuid>) -> Result<Vec<u8>> {
    let (stored_uuid, folder, name): (Option<String>, String, String) = db
        .query_row(
            "SELECT b.uuid, b.path, d.name FROM books b JOIN data d ON d.book = b.id
         WHERE b.id = ?1 AND d.format = 'EPUB'",
            params![id],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .optional()
        .map_err(error)?
        .ok_or("This book no longer has an EPUB. Refresh the Calibre library.")?;
    if book_uuid(stored_uuid) != uuid {
        return Err("This book changed. Refresh the Calibre library.".into());
    }
    if folder.is_empty() || name.is_empty() || name.contains(['/', '\\']) {
        return Err("This book has an invalid path in the Calibre library.".into());
    }
    mounts::read_relative(dir, &format!("{folder}/{name}.epub"), BOOK_LIMIT)
}

#[tauri::command]
pub async fn community_calibre_books(
    window: WebviewWindow,
    token: String,
    mount: Uuid,
) -> Result<Catalog> {
    tauri::async_runtime::spawn_blocking(move || {
        let (db, _) = library(&window, &token, mount)?;
        catalog(&db).map_err(|problem| format!("Could not read the Calibre catalog: {problem}"))
    })
    .await
    .map_err(error)?
}

#[tauri::command]
pub async fn community_calibre_epub(
    window: WebviewWindow,
    token: String,
    mount: Uuid,
    id: i64,
    uuid: Option<Uuid>,
) -> Result<Response> {
    tauri::async_runtime::spawn_blocking(move || {
        let (db, dir) = library(&window, &token, mount)?;
        epub(&db, dir, id, uuid).map(Response::new)
    })
    .await
    .map_err(error)?
}

#[cfg(test)]
mod tests {
    use super::*;
    use cap_std::ambient_authority;
    use std::fs;

    #[test]
    fn calibre_catalog_and_epub_use_the_local_library_read_only() {
        let folder = tempfile::tempdir().unwrap();
        let root = folder.path();
        let database = root.join("metadata.db");
        let db = Connection::open(&database).unwrap();
        let uuid = Uuid::new_v4();
        db.execute_batch(
            "CREATE TABLE books (id INTEGER PRIMARY KEY, uuid TEXT, title TEXT, path TEXT);
             CREATE TABLE authors (id INTEGER PRIMARY KEY, name TEXT);
             CREATE TABLE series (id INTEGER PRIMARY KEY, name TEXT);
             CREATE TABLE tags (id INTEGER PRIMARY KEY, name TEXT);
             CREATE TABLE books_authors_link (book INTEGER, author INTEGER);
             CREATE TABLE books_series_link (book INTEGER, series INTEGER);
             CREATE TABLE books_tags_link (book INTEGER, tag INTEGER);
             CREATE TABLE data (book INTEGER, format TEXT COLLATE NOCASE, name TEXT);
             INSERT INTO authors VALUES (1, 'Émilie');
             INSERT INTO series VALUES (1, 'Science');
             INSERT INTO tags VALUES (1, 'Physics');
             INSERT INTO books_authors_link VALUES (1, 1);
             INSERT INTO books_series_link VALUES (1, 1);
             INSERT INTO books_tags_link VALUES (1, 1);
             INSERT INTO books VALUES (2, NULL, 'No EPUB', 'Missing');
             INSERT INTO data VALUES (1, 'EPUB', 'An ebook'), (2, 'PDF', 'A PDF');",
        )
        .unwrap();
        db.execute(
            "INSERT INTO books VALUES (1, ?1, 'An ebook', 'Émilie/An ebook (1)')",
            [uuid.to_string()],
        )
        .unwrap();
        fs::create_dir_all(root.join("Émilie/An ebook (1)")).unwrap();
        fs::write(
            root.join("Émilie/An ebook (1)/An ebook.epub"),
            b"epub bytes",
        )
        .unwrap();
        let mount = || Dir::open_ambient_dir(root, ambient_authority()).unwrap();
        let readonly = open_catalog(root, &mount()).unwrap();
        assert!(readonly.execute("DELETE FROM books", []).is_err());
        let catalog = catalog(&readonly).unwrap();
        assert!(!catalog.truncated);
        let [book, without_epub] = catalog.books.as_slice() else {
            panic!("Expected two books")
        };
        assert_eq!(book.title, "An ebook");
        assert_eq!(book.authors, "Émilie");
        assert_eq!(book.tags, "Physics");
        assert_eq!(book.series.as_deref(), Some("Science"));
        assert!(book.has_epub);
        assert!(!without_epub.has_epub);
        assert_eq!(
            epub(&readonly, mount(), book.id, book.uuid).unwrap(),
            b"epub bytes"
        );
        assert!(epub(&readonly, mount(), book.id, None).is_err());
        assert!(epub(&readonly, mount(), without_epub.id, None).is_err());
        db.execute("UPDATE books SET path = '../outside' WHERE id = 1", [])
            .unwrap();
        assert!(epub(&readonly, mount(), book.id, book.uuid).is_err());
    }
}
