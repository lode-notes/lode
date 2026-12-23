use super::{
    index::{in_folder, Note},
    outline::{line_starts, Heading},
    vault::{Vault, SEARCH_MATCHES},
};
use percent_encoding::{percent_decode_str, utf8_percent_encode, NON_ALPHANUMERIC};
use pulldown_cmark::{Event, LinkType, Options, Parser, Tag};
use serde::Serialize;
use serde_json::{json, Value};
use std::{
    collections::{BTreeSet, HashMap},
    time::Duration,
};

pub(super) const RELATION_LIMIT: usize = 100;

pub(super) fn link(path: &str, fragment: Option<&str>) -> String {
    let encoded = path
        .split('/')
        .map(|part| percent_encoding::utf8_percent_encode(part, LINK_ESCAPE).to_string())
        .collect::<Vec<_>>()
        .join("/");
    match fragment {
        Some(fragment) => format!("{encoded}#{}", utf8_percent_encode(fragment, LINK_ESCAPE)),
        None => encoded,
    }
}

const LINK_ESCAPE: &percent_encoding::AsciiSet = &NON_ALPHANUMERIC
    .remove(b'.')
    .remove(b'-')
    .remove(b'_')
    .remove(b'~');

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Citation<'a> {
    pub line: usize,
    pub end_line: usize,
    heading: Option<&'a str>,
    heading_line: Option<usize>,
    url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    open_in_lode: Option<String>,
}

pub(super) fn citation<'a>(
    vault: &Vault,
    path: &str,
    headings: &'a [Heading],
    line: usize,
    end_line: usize,
) -> Citation<'a> {
    let index = headings.partition_point(|heading| heading.line <= line);
    let heading = index.checked_sub(1).map(|index| &headings[index]);
    let open_in_lode = lode_citation(vault, path, heading.map_or("", |heading| heading.fragment.as_str()));
    Citation {
        line,
        end_line,
        heading: heading.map(|heading| heading.title.as_str()),
        heading_line: heading.map(|heading| heading.line),
        url: link(path, heading.map(|heading| heading.fragment.as_str())),
        open_in_lode,
    }
}

pub(super) fn lode_citation(vault: &Vault, path: &str, fragment: &str) -> Option<String> {
    vault.navigation.map(|generation| {
        let path = utf8_percent_encode(path, LINK_ESCAPE);
        let fragment = utf8_percent_encode(fragment, LINK_ESCAPE);
        format!("lode://mcp-note/{generation}?path={path}&heading={fragment}")
    })
}

pub(super) struct SearchQuery {
    needle: String,
    terms: BTreeSet<String>,
}

impl SearchQuery {
    pub fn new(query: &str, limit: usize) -> Result<Self, &'static str> {
        let query = query.trim();
        if query.is_empty() || query.len() > 512 {
            return Err("Enter a search query of up to 512 UTF-8 bytes.");
        }
        if !(1..=SEARCH_MATCHES).contains(&limit) {
            return Err("Set the search limit between 1 and 25.");
        }
        let needle = query.to_lowercase();
        let terms = needle.split(|ch: char| !ch.is_alphanumeric())
            .filter(|term| !term.is_empty()).map(str::to_owned).collect();
        Ok(Self { needle, terms })
    }

    pub fn score(&self, text: &str) -> usize {
        let lower = text.to_lowercase();
        let matched: BTreeSet<_> = lower.split(|ch: char| !ch.is_alphanumeric())
            .filter(|term| self.terms.contains(*term)).collect();
        8 * usize::from(lower.contains(&self.needle)) + matched.len()
    }
}

pub(super) fn search(
    vault: &Vault,
    query: &str,
    folder: Option<&str>,
    limit: usize,
    semantic_model: Option<&str>,
) -> Result<String, &'static str> {
    use super::semantic::{cosine, quantize};
    use crate::search_embeddings::search_embeddings;

    let search = SearchQuery::new(query, limit)?;
    let snapshot = vault.index.snapshot(vault, folder)?;
    let mut diagnostic = None;
    let embedding = semantic_model.and_then(|model| {
        let result = tokio::runtime::Handle::current().block_on(async {
            tokio::time::timeout(Duration::from_secs(10), search_embeddings(model.into(), vec![query.trim().into()]))
                .await.map_err(|_| "Local semantic search timed out.".to_owned())?
        });
        match result {
            Ok(result) => Some((result.digest, quantize(&result.embeddings[0]))),
            Err(error) => { diagnostic = Some(error); None }
        }
    });

    let mut keyword = Vec::new();
    let mut semantic = Vec::new();
    let candidates = limit * 2;
    let (mut embedded, mut total) = (0, 0);
    let mut more = snapshot.incomplete;
    for (path, note) in snapshot.notes.iter().filter(|(path, _)| in_folder(path, folder)) {
        let embeddings = embedding.as_ref().map(|_| note.embeddings.lock().unwrap());
        let vectors = embeddings.as_ref().and_then(|cache| cache.as_ref()).filter(|cache| {
            embedding.as_ref().is_some_and(|(digest, _)| cache.digest.as_ref() == digest)
        });
        total += note.passages.len();
        embedded += vectors.map_or(0, |cache| cache.vectors.len());

        let path_match = path.to_lowercase().contains(&search.needle);
        for (index, range) in note.passages.iter().enumerate() {
            let score = search.score(&note.source[range.clone()]) + 4 * usize::from(index == 0 && path_match);
            let similarity = vectors.and_then(|cache| cache.vectors.get(index))
                .zip(embedding.as_ref()).and_then(|(vector, (_, needle))| cosine(vector, needle))
                .filter(|score| *score > 0.25);
            if score > 0 {
                more |= keep_best(&mut keyword, (path.as_str(), index, score), candidates,
                    |a, b| b.2.cmp(&a.2).then_with(|| (a.0, a.1).cmp(&(b.0, b.1))));
            }
            if let Some(score) = similarity {
                more |= keep_best(&mut semantic, (path.as_str(), index, score), candidates,
                    |a, b| b.2.total_cmp(&a.2).then_with(|| (a.0, a.1).cmp(&(b.0, b.1))));
            }
        }
    }
    if embedding.is_some() && embedded < total {
        diagnostic = Some(format!("Local semantic index has embedded {embedded} of {total} passages."));
        more = true;
    }

    let mut ranked = HashMap::new();
    let mut current = HashMap::new();
    let mut checked = |path: &str| *current.entry(path.to_owned()).or_insert_with(|| {
        vault.note_is_current(path, &snapshot.notes[path].stamp)
    });
    more |= keyword.len() > limit || semantic.len() > limit;
    for (rank, (path, index, _)) in keyword.into_iter().filter(|(path, _, _)| checked(path)).take(limit).enumerate() {
        ranked.insert((path, index), (1.0 / (8 + rank) as f32, None));
    }
    for (rank, (path, index, similarity)) in semantic.into_iter().filter(|(path, _, _)| checked(path)).take(limit).enumerate() {
        let entry = ranked.entry((path, index)).or_insert((0.0, None));
        entry.0 += 0.9 / (8 + rank) as f32;
        entry.1 = Some(similarity);
    }
    let mut ranked: Vec<_> = ranked.into_iter().collect();
    ranked.sort_by(|(key_a, (a, _)), (key_b, (b, _))| b.total_cmp(a).then_with(|| key_a.cmp(key_b)));
    more |= ranked.len() > limit;
    let matches: Vec<_> = ranked.into_iter().take(limit).map(|((path, index), (_, similarity))| {
        let note = &snapshot.notes[path];
        let range = &note.passages[index];
        let line = note.lines.partition_point(|&line| line <= range.start);
        let end_line = note.lines.partition_point(|&line| line < range.end);
        let first_match = (line..=end_line).find_map(|number| {
            let start = note.lines[number - 1].max(range.start);
            let end = note.lines.get(number).copied().unwrap_or(range.end).min(range.end);
            let text = &note.source[start..end];
            text.to_lowercase().contains(&search.needle).then_some((number, text))
        });
        let mut result = json!({
            "path":path,"line":first_match.map(|(line, _)| line),
            "preview":first_match.map(|(_, text)| text.trim().chars().take(240).collect::<String>()),
            "excerpt":&note.source[range.clone()],"revision":note.revision,
            "citation":citation(vault, path, &note.headings, line, end_line)
        });
        if let Some(similarity) = similarity { result["semanticSimilarity"] = json!(similarity); }
        result
    }).collect();
    let mode = if embedded > 0 { "hybrid" } else { "keyword" };
    Ok(json!({"matches":matches,"truncated":more,"mode":mode,"semanticDiagnostic":diagnostic}).to_string())
}

pub(super) fn keep_best<T>(items: &mut Vec<T>, value: T, limit: usize, compare: impl Fn(&T, &T) -> std::cmp::Ordering) -> bool {
    let rank = items.partition_point(|other| compare(other, &value).is_le());
    if rank == limit { return true; }
    let full = items.len() == limit;
    items.insert(rank, value);
    if full { items.pop(); }
    full
}

pub(super) struct Reference {
    pub target: String,
    wiki: bool,
    pub line: usize,
}

pub(super) fn references(source: &str, lines: &[usize]) -> Vec<Reference> {
    let markdown = source.strip_prefix('\u{feff}').unwrap_or(source);
    let prefix = source.len() - markdown.len();
    Parser::new_ext(
        markdown,
        Options::ENABLE_WIKILINKS | Options::ENABLE_YAML_STYLE_METADATA_BLOCKS,
    )
    .into_offset_iter()
    .filter_map(|(event, range)| {
        let (kind, target) = match event {
            Event::Start(
                Tag::Link {
                    link_type,
                    dest_url,
                    ..
                }
                | Tag::Image {
                    link_type,
                    dest_url,
                    ..
                },
            ) => (link_type, dest_url),
            _ => return None,
        };
        Some(Reference {
            target: target.into_string(),
            wiki: matches!(kind, LinkType::WikiLink { .. }),
            line: lines.partition_point(|&offset| offset <= prefix + range.start),
        })
    })
    .collect()
}

pub(super) struct LinkIndex {
    exact: BTreeSet<String>,
    folded: HashMap<String, Option<String>>,
    suffixes: HashMap<String, Option<String>>,
}

impl LinkIndex {
    pub fn new(files: BTreeSet<String>) -> Self {
        let mut index = Self {
            exact: files,
            folded: HashMap::new(),
            suffixes: HashMap::new(),
        };
        let add = |map: &mut HashMap<String, Option<String>>, key: String, path: &str| {
            let entry = map.entry(key).or_insert_with(|| Some(path.to_owned()));
            if entry.as_deref() != Some(path) {
                *entry = None;
            }
        };
        for file in &index.exact {
            let lower = file.to_lowercase();
            add(&mut index.folded, lower.clone(), file);
            for start in std::iter::once(0).chain(lower.match_indices('/').map(|(i, _)| i + 1)) {
                let suffix = &lower[start..];
                add(&mut index.suffixes, suffix.into(), file);
                if let Some(short) = suffix.strip_suffix(".md") {
                    add(&mut index.suffixes, short.into(), file);
                }
            }
        }
        index
    }

    pub fn resolve(&self, from: &str, reference: &Reference) -> Option<&str> {
        let (raw, _) = reference
            .target
            .split_once('#')
            .unwrap_or((&reference.target, ""));
        if raw.is_empty() {
            return reference
                .target
                .starts_with('#')
                .then(|| self.exact.get(from))
                .flatten()
                .map(String::as_str);
        }
        if raw.starts_with("//") {
            return None;
        }
        let name = if reference.wiki {
            raw.trim().into()
        } else {
            percent_decode_str(raw).decode_utf8().ok()?
        };
        if name.contains([':', '\\', '\0']) || name.starts_with("//") {
            return None;
        }
        let folder = from.rsplit_once('/').map_or("", |(folder, _)| folder);
        let absolute = name.starts_with('/');
        let parent_relative = name.starts_with("../");
        let relative = format!("{folder}/{name}");
        let mut candidates = if absolute {
            vec![name.as_ref()]
        } else {
            vec![relative.as_str()]
        };
        if reference.wiki && !absolute && !parent_relative {
            let position = usize::from(!name.contains('/'));
            candidates.insert(position, &name);
        }
        for candidate in candidates {
            let mut parts = Vec::new();
            let mut valid = true;
            for part in candidate.split('/') {
                match part {
                    "" | "." => (),
                    ".." => {
                        if parts.pop().is_none() {
                            valid = false;
                            break;
                        }
                    }
                    value => parts.push(value),
                }
            }
            if !valid {
                continue;
            }
            let candidate = parts.join("/");
            for path in [&candidate, &format!("{candidate}.md")] {
                if let Some(file) = self.exact.get(path) {
                    return Some(file);
                }
                if let Some(file) = self
                    .folded
                    .get(&path.to_lowercase())
                    .and_then(Option::as_deref)
                {
                    return Some(file);
                }
            }
        }
        if !reference.wiki || name.starts_with(['.', '/']) {
            return None;
        }
        self.suffixes
            .get(&name.to_lowercase())
            .and_then(Option::as_deref)
    }
}

pub(super) fn note_context(vault: &Vault, path: &str) -> Result<String, &'static str> {
    let snapshot = vault.index.snapshot(vault, None)?;
    let current;
    let note = match snapshot.notes.get(path).filter(|note| vault.note_is_current(path, &note.stamp)) {
        Some(note) => note.as_ref(),
        None => {
            let (source, stamp) = vault.current_note(path)?;
            current = Note::new(source, stamp);
            &current
        }
    };
    let mut outgoing = Vec::new();
    for reference in &note.references {
        if let Some(target) = snapshot.links.resolve(path, reference)
            .filter(|target| vault.note_is_current(target, &snapshot.notes[*target].stamp)) {
            let fragment = reference
                .target
                .split_once('#')
                .map(|(_, fragment)| fragment);
            outgoing.push(json!({"path":target,"heading":fragment,"line":reference.line,"sourceTarget":reference.target}));
            if outgoing.len() > RELATION_LIMIT { break; }
        }
    }
    let mut backlinks = Vec::new();
    for (name, index) in snapshot.backlinks.get(path).into_iter().flatten() {
        let linked = &snapshot.notes[name];
        if vault.note_is_current(name, &linked.stamp) {
            let reference = &linked.references[*index];
            backlinks.push(json!({"path":name,"line":reference.line,"sourceTarget":reference.target}));
        }
    }
    let limited = backlinks.len() > RELATION_LIMIT || outgoing.len() > RELATION_LIMIT;
    backlinks.truncate(RELATION_LIMIT);
    outgoing.truncate(RELATION_LIMIT);
    Ok(json!({
        "path":path,"revision":note.revision,"outgoingLinks":outgoing,"backlinks":backlinks,
        "tags":note.tags,"properties":note.properties,"truncated":limited || snapshot.incomplete
    }).to_string())
}

pub(super) struct Metadata {
    pub tags: BTreeSet<String>,
    pub raw: Value,
    pub fields: serde_json::Map<String, Value>,
}

pub(super) fn metadata(source: &str) -> Metadata {
    let mut tags = BTreeSet::new();
    let source = source.strip_prefix('\u{feff}').unwrap_or(source);
    let offsets = line_starts(source);
    let yaml = offsets
        .get(1)
        .copied()
        .filter(|&start| source[..start].trim_end() == "---")
        .and_then(|start| {
            offsets
                .iter()
                .copied()
                .skip(1)
                .find(|&offset| {
                    source[offset..]
                        .lines()
                        .next()
                        .is_some_and(|line| matches!(line.trim_end(), "---" | "..."))
                })
                .map(|end| &source[start..end])
        });
    let mut fields: serde_json::Map<String, Value> = yaml
        .and_then(|yaml| serde_yaml_ng::from_str(yaml).ok())
        .unwrap_or_default();
    let mut keys: BTreeSet<_> = fields.keys().map(|key| key.to_ascii_lowercase()).collect();
    let mut inline = Vec::new();
    let mut list_depth = 0usize;
    let mut protected = 0usize;
    for event in Parser::new_ext(
        source,
        Options::ENABLE_WIKILINKS | Options::ENABLE_YAML_STYLE_METADATA_BLOCKS,
    ) {
        match event {
            Event::Start(Tag::MetadataBlock(_)) => protected += 1,
            Event::Start(Tag::CodeBlock(_) | Tag::Link { .. } | Tag::Image { .. }) => {
                protected += 1
            }
            Event::End(
                pulldown_cmark::TagEnd::MetadataBlock(_)
                | pulldown_cmark::TagEnd::CodeBlock
                | pulldown_cmark::TagEnd::Link
                | pulldown_cmark::TagEnd::Image,
            ) => protected = protected.saturating_sub(1),
            Event::Start(Tag::Item) => list_depth += 1,
            Event::End(pulldown_cmark::TagEnd::Item) => list_depth = list_depth.saturating_sub(1),
            Event::Text(text) if protected == 0 => {
                for token in text.split_whitespace() {
                    if let Some(tag) = token.trim_start_matches(['(', '[']).strip_prefix('#') {
                        let name: String = tag
                            .chars()
                            .take_while(|ch| ch.is_alphanumeric() || matches!(ch, '-' | '_' | '/'))
                            .collect();
                        if name.chars().any(char::is_alphabetic) {
                            tags.insert(name.to_lowercase());
                        }
                    }
                }
                if let Some((key, value)) = text.split_once("::") {
                    let key = key.trim().trim_start_matches(['[', '(']);
                    if !key.is_empty()
                        && key
                            .chars()
                            .all(|ch| ch.is_alphanumeric() || matches!(ch, ' ' | '_' | '-'))
                    {
                        let value = value.trim().trim_end_matches([']', ')']);
                        inline.push(json!({"name":key,"value":value}));
                        if list_depth == 0 && !value.is_empty() && keys.insert(key.to_ascii_lowercase()) {
                            fields.insert(key.into(), Value::String(value.into()));
                        }
                    }
                }
            }
            _ => (),
        }
    }
    if let Some(yaml) = yaml {
        let mut in_tags = false;
        for line in yaml.lines() {
            if !line.starts_with(char::is_whitespace) && !line.starts_with('-') {
                in_tags = line
                    .split_once(':')
                    .is_some_and(|(key, _)| key.eq_ignore_ascii_case("tags"));
            }
            if in_tags {
                let text = line.split_once(':').map_or(line, |(_, value)| value);
                for tag in text
                    .trim()
                    .trim_start_matches("- ")
                    .trim_matches(['[', ']'])
                    .split(',')
                {
                    let tag = tag.trim().trim_matches(['\'', '"']).trim_start_matches('#');
                    if !tag.is_empty()
                        && tag
                            .chars()
                            .all(|ch| ch.is_alphanumeric() || matches!(ch, '-' | '_' | '/'))
                    {
                        tags.insert(tag.to_lowercase());
                    }
                }
            }
        }
    }
    Metadata { tags, raw: json!({"frontmatterYaml":yaml,"inline":inline}), fields }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn local_mcp_retrieval_preserves_exact_citations_and_scoped_relationships() {
        let temp = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(temp.path()).unwrap();
        fs::create_dir(root.join("Shared")).unwrap();
        let markdown = "---\r\ntags: [review, project/alpha]\r\nowner: Ada\r\n---\r\n# Plan\r\nNotes.\r\n# Plan\r\n  Exact 'needle'  \r\n[[Next]] [[Private]] #inline\r\n";
        fs::write(root.join("Shared/Weekly review.md"), markdown).unwrap();
        fs::write(
            root.join("Shared/Next.md"),
            "[Review](Weekly%20review.md#plan-1)\n",
        )
        .unwrap();
        fs::write(root.join("Private.md"), "[[Weekly review]] Private.\n").unwrap();
        let mut vault = Vault::open(&root, "Shared".into()).unwrap();
        vault.navigation = Some(uuid::Uuid::new_v4());
        let result: Value =
            serde_json::from_str(&search(&vault, "needle", None, 5, None).unwrap()).unwrap();
        let found = &result["matches"][0];
        assert_eq!(
            found["excerpt"],
            "# Plan\r\n  Exact 'needle'  \r\n[[Next]] [[Private]] #inline\r\n"
        );
        assert_eq!(found["citation"]["headingLine"], 7);
        assert_eq!(found["line"], 8);
        assert_eq!(found["citation"]["url"], "Shared/Weekly%20review.md#plan-1");
        assert!(found["citation"]["openInLode"]
            .as_str()
            .unwrap()
            .ends_with("path=Shared%2FWeekly%20review.md&heading=plan-1"));
        let context: Value =
            serde_json::from_str(&note_context(&vault, "Shared/Weekly review.md").unwrap())
                .unwrap();
        assert_eq!(context["outgoingLinks"].as_array().unwrap().len(), 1);
        assert_eq!(context["outgoingLinks"][0]["path"], "Shared/Next.md");
        assert_eq!(context["backlinks"].as_array().unwrap().len(), 1);
        assert_eq!(context["backlinks"][0]["path"], "Shared/Next.md");
        assert_eq!(
            context["tags"],
            json!(["inline", "project/alpha", "review"])
        );
        assert!(context["properties"]["frontmatterYaml"]
            .as_str()
            .unwrap()
            .contains("owner: Ada"));
    }

    #[test]
    fn local_mcp_retrieval_tracks_source_lines_and_counts_only_resolved_links() {
        let temp = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(temp.path()).unwrap();
        let external = "[Website](https://example.com) ".repeat(RELATION_LIMIT);
        let source = format!(
            "\u{feff}---\r\ntitle: '[[Target]]'\r\n---\r\n# Heading\r\rExact needle\r{external}[[Target]]\r"
        );
        fs::write(root.join("Source.md"), &source).unwrap();
        fs::write(root.join("Target.md"), "# Target\n").unwrap();
        let vault = Vault::open(&root, String::new()).unwrap();
        let result: Value = serde_json::from_str(&search(&vault, "needle", None, 5, None).unwrap()).unwrap();
        assert_eq!(result["matches"][0]["line"], 6);
        let context: Value = serde_json::from_str(&note_context(&vault, "Source.md").unwrap()).unwrap();
        assert_eq!(context["outgoingLinks"], json!([
            { "path": "Target.md", "heading": null, "line": 7, "sourceTarget": "Target" }
        ]));
        assert_eq!(context["truncated"], false);
    }
}
