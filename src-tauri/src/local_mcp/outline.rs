use super::vault::note_revision;
use pulldown_cmark::{Event, Options, Parser, Tag, TagEnd};
use serde::Serialize;
use std::collections::{HashMap, HashSet};

const MAX_HEADINGS: usize = 250;
const MAX_TITLE_CHARS: usize = 240;

#[derive(Serialize)]
pub(super) struct Outline {
    headings: Vec<Heading>,
    truncated: bool,
    revision: String,
}

#[derive(Serialize)]
pub(super) struct Heading {
    pub title: String,
    pub level: u8,
    pub line: usize,
    #[serde(skip)]
    pub fragment: String,
}

pub(super) fn line_starts(markdown: &str) -> Vec<usize> {
    let bytes = markdown.as_bytes();
    std::iter::once(0)
        .chain(bytes.iter().enumerate().filter_map(|(offset, &byte)| {
            (byte == b'\n' || (byte == b'\r' && bytes.get(offset + 1) != Some(&b'\n')))
                .then_some(offset + 1)
        }))
        .collect()
}

fn headings<'a>(markdown: &'a str, lines: &'a [usize]) -> impl Iterator<Item = Heading> + 'a {
    let source = markdown.strip_prefix('\u{feff}').unwrap_or(markdown);
    let prefix = markdown.len() - source.len();
    let parser = Parser::new_ext(source, Options::ENABLE_YAML_STYLE_METADATA_BLOCKS);
    let mut current: Option<Heading> = None;
    parser.into_offset_iter().filter_map(move |(event, range)| {
        match event {
            Event::Start(Tag::Heading { level, .. }) => {
                current = Some(Heading {
                    title: String::new(),
                    level: level as u8,
                    line: lines.partition_point(|&offset| offset <= prefix + range.start),
                    fragment: String::new(),
                });
            }
            Event::End(TagEnd::Heading(_)) => {
                if let Some(mut heading) = current.take() {
                    heading.title = heading.title.trim().to_owned();
                    return Some(heading);
                }
            }
            Event::Text(text) | Event::Code(text) => {
                if let Some(heading) = current.as_mut() {
                    heading.title.push_str(&text);
                }
            }
            Event::SoftBreak | Event::HardBreak => {
                if let Some(heading) = current.as_mut() {
                    heading.title.push(' ');
                }
            }
            _ => {}
        }
        None
    })
}

pub(super) fn linked_headings(markdown: &str, lines: &[usize]) -> Vec<Heading> {
    let mut headings: Vec<_> = headings(markdown, lines).collect();
    let slugs: Vec<String> = headings.iter().map(|heading| {
        heading.title.to_lowercase().chars()
            .filter(|ch| ch.is_alphanumeric() || ch.is_whitespace() || matches!(ch, '-' | '_'))
            .collect::<String>().split_whitespace().collect::<Vec<_>>().join("-")
    }).collect();
    let reserved: HashSet<&str> = slugs.iter().map(String::as_str).collect();
    let mut used = HashSet::new();
    let mut counters = HashMap::new();
    for (heading, slug) in headings.iter_mut().zip(&slugs) {
        let base = if slug.is_empty() { "section" } else { slug };
        let mut fragment = base.to_owned();
        if used.contains(&fragment) || (slug.is_empty() && reserved.contains(base)) {
            let count = counters.entry(base).or_insert(0);
            loop {
                *count += 1;
                fragment = format!("{base}-{count}");
                if !reserved.contains(fragment.as_str()) && !used.contains(&fragment) { break; }
            }
        }
        used.insert(fragment.clone());
        heading.fragment = fragment;
        heading.title = heading.title.chars().take(MAX_TITLE_CHARS).collect();
    }
    headings
}

pub(super) fn note_outline(markdown: &str) -> Outline {
    let lines = line_starts(markdown);
    let mut headings = linked_headings(markdown, &lines).into_iter();
    Outline {
        headings: headings.by_ref().take(MAX_HEADINGS).collect(),
        truncated: headings.next().is_some(),
        revision: note_revision(markdown),
    }
}

pub(super) fn note_section(markdown: &str, line: usize) -> Result<&str, &'static str> {
    let lines = line_starts(markdown);
    let mut headings = headings(markdown, &lines);
    let heading = headings
        .find(|heading| heading.line >= line)
        .filter(|heading| heading.line == line)
        .ok_or("No heading starts on that line. Get the note outline again.")?;
    let end = headings
        .find(|next| next.level <= heading.level)
        .map_or(markdown.len(), |next| lines[next.line - 1]);
    Ok(&markdown[lines[heading.line - 1]..end])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn local_mcp_outline_uses_markdown_headings_and_source_lines() {
        let markdown = "\u{feff}---\r\ntitle: A note\r\n---\r\n# First *heading*\r\n\r\n```md\r\n# Example\r\n```\r\n\r\nA `Setext` heading\r\n---\r\n";
        let outline = note_outline(markdown);
        let headings: Vec<_> = outline
            .headings
            .iter()
            .map(|heading| (heading.level, heading.title.as_str(), heading.line))
            .collect();
        assert_eq!(
            headings,
            [(1, "First heading", 4), (2, "A Setext heading", 10)]
        );
        assert!(!outline.truncated);
        let outline = note_outline(&"# Heading\n".repeat(MAX_HEADINGS + 1));
        assert_eq!(outline.headings.len(), MAX_HEADINGS);
        assert!(outline.truncated);
    }

    #[test]
    fn local_mcp_outline_sections_preserve_source_and_include_subheadings() {
        let source =
            "\u{feff}# Title\r\n\r\n## Repeat\r\n**Body**\r\n### Child\r\n\r\n## Repeat\r\nLast";
        assert_eq!(note_section(source, 1), Ok(source));
        assert_eq!(
            note_section(source, 3),
            Ok("## Repeat\r\n**Body**\r\n### Child\r\n\r\n")
        );
        assert_eq!(note_section(source, 7), Ok("## Repeat\r\nLast"));
        assert!(note_section(source, 4).is_err());
        assert!(note_section(source, 0).is_err());
        assert_eq!(
            note_section("Title\n=====\n\nBody\n\n# Next", 1),
            Ok("Title\n=====\n\nBody\n\n")
        );
    }
}
