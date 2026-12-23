use super::{
    index::{in_folder, Snapshot},
    retrieval::{citation, keep_best, link, lode_citation, Reference, SearchQuery},
    vault::{Stamp, Vault, PDF_BYTES, SEARCH_MATCHES},
};
use percent_encoding::percent_decode_str;
use serde::Deserialize;
use serde_json::{json, Value};
use std::{cmp::Ordering, collections::BTreeMap, sync::Mutex};

const MAX_PAGES: usize = 512;
const PDF_TEXT_BYTES: usize = 2 * 1024 * 1024;
const CACHE_BYTES: usize = 64 * 1024 * 1024;
const EXCERPT_CHARS: usize = 1000;

pub(super) struct Highlight {
    text: String,
    line: usize,
    end: usize,
    page_label: Option<String>,
    pdf_reference: Option<usize>,
}

#[derive(Default)]
pub(super) struct PdfIndex(Mutex<BTreeMap<String, PdfText>>);

struct PdfText {
    stamp: Stamp,
    passages: Vec<(u32, String)>,
    size: usize,
    incomplete: bool,
}

pub(super) fn page_number(fragment: &str) -> Option<u32> {
    let value = fragment.strip_prefix("page=")?.split('&').next()?;
    (value.len() <= 9 && value.bytes().all(|byte| byte.is_ascii_digit()))
        .then(|| value.parse::<u32>().ok())
        .flatten()
        .filter(|&page| page > 0)
}

fn marker(line: &str, prefix: &str) -> bool {
    line.strip_prefix(prefix)
        .and_then(|tail| tail.strip_suffix(" -->"))
        .is_some_and(|id| id.len() == 64 && id.bytes().all(|byte| byte.is_ascii_hexdigit()))
}

pub(super) fn highlights(
    source: &str,
    offsets: &[usize],
    references: &[Reference],
) -> Vec<Highlight> {
    let line = |index: usize| -> &str {
        source
            .get(offsets[index]..offsets.get(index + 1).copied().unwrap_or(source.len()))
            .unwrap_or_default()
            .trim_end_matches(['\r', '\n'])
    };
    let quote = |index: usize| {
        line(index)
            .strip_prefix('>')
            .map(|text| text.strip_prefix(' ').unwrap_or(text))
    };
    let mut highlights = Vec::new();
    if (0..offsets.len()).any(|index| marker(line(index), "<!-- lode-reading-document: ")) {
        for index in
            (0..offsets.len()).filter(|index| marker(line(*index), "<!-- lode-reading-highlight: "))
        {
            let Some(start) =
                (index + 1..offsets.len()).find(|&index| !line(index).trim().is_empty())
            else {
                continue;
            };
            let text: Vec<_> = (start..offsets.len()).map_while(quote).collect();
            if text.is_empty() {
                continue;
            }
            let end = start + text.len();
            let page_label = (end..offsets.len())
                .find(|&index| !line(index).trim().is_empty())
                .and_then(|index| line(index).strip_prefix('*')?.strip_suffix('*'))
                .and_then(|location| location.rsplit(" · ").next()?.strip_prefix("Page "))
                .map(str::to_owned);
            highlights.push(Highlight {
                text: text.join("\n"),
                line: start + 1,
                end,
                page_label,
                pdf_reference: None,
            });
        }
    }
    for (index, reference) in references.iter().enumerate() {
        let Some((target, fragment)) = reference.target.split_once('#') else {
            continue;
        };
        let Ok(target) = percent_decode_str(target).decode_utf8() else {
            continue;
        };
        let Ok(fragment) = percent_decode_str(fragment).decode_utf8() else {
            continue;
        };
        if !super::vault::pdf(&target) || !fragment.contains("&highlight=") {
            continue;
        }
        let Some(page) = page_number(&fragment) else {
            continue;
        };
        let Some(last) = (0..reference.line - 1)
            .rev()
            .find(|&index| !line(index).trim().is_empty())
        else {
            continue;
        };
        let mut text: Vec<_> = (0..=last).rev().map_while(quote).collect();
        if text.is_empty() {
            continue;
        }
        let line = last + 2 - text.len();
        text.reverse();
        highlights.push(Highlight {
            text: text.join("\n"),
            line,
            end: reference.line,
            page_label: Some(page.to_string()),
            pdf_reference: Some(index),
        });
    }
    highlights
}

fn pdf_citation(vault: &Vault, path: &str, page: u32) -> Value {
    let fragment = format!("page={page}");
    json!({"path":path,"page":page,"url":format!("{}#{fragment}", link(path, None)),
        "openInLode":lode_citation(vault, path, &fragment)})
}

impl PdfText {
    fn read(vault: &Vault, path: &str, stamp: &Stamp, budget: usize) -> Self {
        let mut output = Self {
            stamp: stamp.clone(),
            passages: Vec::new(),
            size: 0,
            incomplete: true,
        };
        let Ok(bytes) = vault.read_indexed_pdf(path, stamp) else {
            return output;
        };
        let Ok(doc) = lopdf::Document::load_mem(&bytes) else {
            return output;
        };
        if doc.is_encrypted() || doc.encryption_state.is_some() {
            return output;
        }
        let count = doc.page_iter().count();
        output.incomplete = count == 0 || count > MAX_PAGES;
        for page in 1..=count.min(MAX_PAGES) as u32 {
            let mut found = false;
            let mut passage = String::new();
            for result in doc.extract_text_chunks(&[page]) {
                let Ok(text) = result else {
                    output.incomplete = true;
                    continue;
                };
                for word in text.split_whitespace() {
                    if output.size + word.len() + 1 > budget.min(PDF_TEXT_BYTES) {
                        output.incomplete = true;
                        if !passage.is_empty() {
                            output.passages.push((page, passage));
                        }
                        return output;
                    }
                    let word = word.chars().take(EXCERPT_CHARS).collect::<String>();
                    if passage.len() + word.len() + 1 > EXCERPT_CHARS && !passage.is_empty() {
                        output.passages.push((page, std::mem::take(&mut passage)));
                    }
                    found = true;
                    output.size += word.len() + 1;
                    if !passage.is_empty() {
                        passage.push(' ');
                    }
                    passage.push_str(&word);
                }
            }
            if !passage.is_empty() {
                output.passages.push((page, passage));
            }
            output.incomplete |= !found;
        }
        output
    }
}

#[derive(Default, Deserialize)]
#[serde(rename_all = "snake_case")]
enum Kind {
    #[default]
    All,
    Pdf,
    Highlight,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Search {
    query: String,
    folder: Option<String>,
    kind: Option<Kind>,
    limit: Option<usize>,
}

struct Hit {
    rank: usize,
    path: String,
    position: usize,
    result: Value,
}

fn order(a: &Hit, b: &Hit) -> Ordering {
    b.rank
        .cmp(&a.rank)
        .then_with(|| (&a.path, a.position).cmp(&(&b.path, b.position)))
}

impl Search {
    pub fn run(self, vault: &Vault) -> Result<String, &'static str> {
        let limit = self.limit.unwrap_or(SEARCH_MATCHES);
        let query = SearchQuery::new(&self.query, limit)?;
        let folder = self.folder.as_deref();
        let kind = self.kind.unwrap_or_default();
        if matches!(kind, Kind::Pdf) && !vault.allow_attachments {
            return Err("PDF attachments are off for this share.");
        }
        let snapshot = vault.index.snapshot(vault, folder)?;
        let mut hits = Vec::new();
        let mut more = false;
        let mut skipped_pdfs = 0;
        if !matches!(kind, Kind::Pdf) {
            more |= search_highlights(vault, &snapshot, folder, &query, &mut hits, limit);
        }
        if vault.allow_attachments && !matches!(kind, Kind::Highlight) {
            let mut cache = vault.index.pdfs.0.lock().unwrap();
            cache.retain(|path, pdf| snapshot.pdfs.get(path) == Some(&pdf.stamp));
            let mut remaining =
                CACHE_BYTES.saturating_sub(cache.values().map(|pdf| pdf.size).sum());
            for (path, stamp) in snapshot
                .pdfs
                .iter()
                .filter(|(path, _)| in_folder(path, folder))
            {
                if stamp.size > PDF_BYTES as u64 || !vault.pdf_is_current(path, stamp) {
                    skipped_pdfs += 1;
                    continue;
                }
                let text = match cache.entry(path.clone()) {
                    std::collections::btree_map::Entry::Occupied(entry) => entry.into_mut(),
                    std::collections::btree_map::Entry::Vacant(entry) => {
                        if remaining < PDF_TEXT_BYTES {
                            skipped_pdfs += 1;
                            continue;
                        }
                        let text = PdfText::read(vault, path, stamp, remaining);
                        remaining -= text.size;
                        entry.insert(text)
                    }
                };
                skipped_pdfs += usize::from(text.incomplete);
                let path_score = query.score(path);
                for (index, (page, excerpt)) in text.passages.iter().enumerate() {
                    let rank = query.score(excerpt) + path_score;
                    if rank > 0 {
                        more |= keep_best(
                            &mut hits,
                            Hit {
                                rank,
                                path: path.clone(),
                                position: index,
                                result: json!({"kind":"pdf","path":path,"page":page,"excerpt":excerpt,
                                "citation":pdf_citation(vault, path, *page)}),
                            },
                            limit,
                            order,
                        );
                    }
                }
            }
        }
        let matches: Vec<_> = hits.into_iter().map(|hit| hit.result).collect();
        let incomplete = snapshot.incomplete || skipped_pdfs > 0;
        Ok(
            json!({"matches":matches,"truncated":more || incomplete,"incomplete":incomplete,
            "pdfsShared":vault.allow_attachments,"incompletePdfs":skipped_pdfs})
            .to_string(),
        )
    }
}

fn search_highlights(
    vault: &Vault,
    snapshot: &Snapshot,
    folder: Option<&str>,
    query: &SearchQuery,
    hits: &mut Vec<Hit>,
    limit: usize,
) -> bool {
    let mut more = false;
    for (path, note) in snapshot
        .notes
        .iter()
        .filter(|(path, _)| in_folder(path, folder))
    {
        let mut current = None;
        for highlight in &note.highlights {
            let rank = query.score(&highlight.text);
            if rank == 0 {
                continue;
            }
            if !*current.get_or_insert_with(|| vault.note_is_current(path, &note.stamp)) {
                break;
            }
            let page = highlight
                .page_label
                .as_deref()
                .and_then(|label| label.parse::<u32>().ok())
                .filter(|page| *page > 0);
            let mut result = json!({"kind":"highlight","path":path,"page":page,"pageLabel":highlight.page_label,
                "excerpt":highlight.text.chars().take(EXCERPT_CHARS).collect::<String>(),
                "citation":citation(vault, path, &note.headings, highlight.line, highlight.end),"revision":note.revision});
            if let Some((reference, page)) = highlight.pdf_reference.zip(page) {
                if let Some(pdf) = snapshot
                    .pdf_links
                    .resolve(path, &note.references[reference])
                    .filter(|pdf| vault.pdf_is_current(pdf, &snapshot.pdfs[*pdf]))
                {
                    result["sourceCitation"] = pdf_citation(vault, pdf, page);
                }
            }
            more |= keep_best(
                hits,
                Hit {
                    rank,
                    path: path.clone(),
                    position: highlight.line,
                    result,
                },
                limit,
                order,
            );
        }
    }
    more
}

#[cfg(test)]
mod tests {
    use super::*;
    use lopdf::content::{Content, Operation};
    use lopdf::{dictionary, Document, Object, Stream};
    use std::{fs, path::Path};

    fn pdf_fixture(path: &Path, page_two: &str) {
        let mut doc = Document::with_version("1.5");
        let pages = doc.new_object_id();
        let font = doc.add_object(
            dictionary! { "Type" => "Font", "Subtype" => "Type1", "BaseFont" => "Helvetica" },
        );
        let resources = doc.add_object(dictionary! { "Font" => dictionary! { "F1" => font } });
        let kids: Vec<Object> = ["Cover page", page_two]
            .into_iter()
            .map(|text| {
                let content = Content {
                    operations: vec![
                        Operation::new("BT", vec![]),
                        Operation::new("Tf", vec!["F1".into(), 12.into()]),
                        Operation::new("Tj", vec![Object::string_literal(text)]),
                        Operation::new("ET", vec![]),
                    ],
                };
                let stream = doc.add_object(Stream::new(dictionary! {}, content.encode().unwrap()));
                doc.add_object(
                    dictionary! { "Type" => "Page", "Parent" => pages, "Contents" => stream },
                )
                .into()
            })
            .collect();
        doc.objects.insert(pages, dictionary! { "Type" => "Pages", "Kids" => kids, "Count" => 2,
            "Resources" => resources, "MediaBox" => vec![0.into(), 0.into(), 600.into(), 800.into()] }.into());
        let catalog = doc.add_object(dictionary! { "Type" => "Catalog", "Pages" => pages });
        doc.trailer.set("Root", catalog);
        doc.save(path).unwrap();
    }

    fn search(vault: &Vault, query: &str, kind: &str) -> Result<Value, &'static str> {
        let search: Search = serde_json::from_value(json!({"query":query,"kind":kind})).unwrap();
        search
            .run(vault)
            .map(|result| serde_json::from_str(&result).unwrap())
    }

    #[test]
    fn local_mcp_attachment_search_cites_pdf_pages_and_imported_markdown_within_the_share() {
        let temp = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(temp.path()).unwrap();
        fs::create_dir(root.join("Shared")).unwrap();
        pdf_fixture(&root.join("Shared/Guide copy.pdf"), "reconcile");
        pdf_fixture(&root.join("Private.pdf"), "reconcile");
        let reading_note = format!("# Book\n\n<!-- lode-reading-document: {} -->\n\n## Highlights\n\n<!-- lode-reading-highlight: {} -->\n\n> provenance\n\n*Chapter one · Page 47*\n\n> **Reader note:**\n> commentary\n",
            "a".repeat(64), "b".repeat(64));
        fs::write(root.join("Shared/Book.md"), reading_note).unwrap();
        fs::write(root.join("Shared/Quote.md"), "# Quote\n\n> attached\n\n[Page 2](</Shared/Guide%20copy.pdf#page%3D2%26highlight%3D0,0,3,4>)\n").unwrap();
        let mut vault = Vault::open(&root, "Shared".into()).unwrap();
        vault.navigation = Some(uuid::Uuid::new_v4());
        assert!(search(&vault, "reconcile", "pdf").is_err());
        let highlights = search(&vault, "provenance", "all").unwrap();
        assert_eq!(highlights["matches"][0]["page"], 47);
        assert_eq!(
            highlights["matches"][0]["citation"]["url"],
            "Shared/Book.md#highlights"
        );
        assert_eq!(highlights["matches"][0]["citation"]["line"], 9);
        let mut vault = Vault::open(&root, "Shared".into()).unwrap();
        vault.allow_attachments = true;
        let matched = search(&vault, "reconcile", "pdf").unwrap();
        assert_eq!(matched["matches"].as_array().unwrap().len(), 1);
        assert_eq!(matched["matches"][0]["page"], 2);
        assert_eq!(
            matched["matches"][0]["citation"]["url"],
            "Shared/Guide%20copy.pdf#page=2"
        );
        let quoted = search(&vault, "attached", "highlight").unwrap();
        assert_eq!(
            quoted["matches"][0]["citation"]["url"],
            "Shared/Quote.md#quote"
        );
        assert_eq!(
            quoted["matches"][0]["sourceCitation"]["url"],
            "Shared/Guide%20copy.pdf#page=2"
        );
        pdf_fixture(&root.join("Shared/Guide copy.pdf"), "replaced PDF text");
        vault.index.invalidate();
        assert_eq!(
            search(&vault, "reconcile", "pdf").unwrap()["matches"],
            json!([])
        );
        assert_eq!(
            search(&vault, "replaced", "pdf").unwrap()["matches"][0]["page"],
            2
        );
    }
}
