use super::record::{Record, MAX_NOTE, PROJECT_SETTINGS_PATH};
use std::ops::Range;

pub(super) fn notes(base: &Record, local: &Record, remote: &Record) -> Option<Record> {
    // A path change or deletion can conflict independently of the Markdown.
    if base.path == PROJECT_SETTINGS_PATH || base.path != local.path || base.path != remote.path {
        return None;
    }
    let text = merge(
        base.text.as_deref()?,
        local.text.as_deref()?,
        remote.text.as_deref()?,
    )?;
    (text.len() <= MAX_NOTE).then(|| Record {
        path: base.path.clone(),
        text: Some(text),
    })
}

#[derive(PartialEq, Eq)]
struct Edit<'a> {
    range: Range<usize>,
    replacement: &'a [&'a str],
}

fn lines(text: &str) -> Vec<&str> {
    // Keep original separators, including bare CR and an unterminated final line.
    let mut at = 0;
    let mut result = Vec::new();
    let mut bytes = text.bytes().enumerate().peekable();
    while let Some((index, byte)) = bytes.next() {
        if byte == b'\r' || byte == b'\n' {
            let end = if byte == b'\r' && bytes.peek().is_some_and(|&(_, b)| b == b'\n') {
                bytes.next().unwrap().0 + 1
            } else {
                index + 1
            };
            result.push(&text[at..end]);
            at = end;
        }
    }
    if at < text.len() {
        result.push(&text[at..]);
    }
    result
}

fn edits<'a>(base: &[&str], changed: &'a [&'a str]) -> Option<Vec<Edit<'a>>> {
    let prefix = base.iter().zip(changed).take_while(|(a, b)| a == b).count();
    let base = &base[prefix..];
    let changed = &changed[prefix..];
    let suffix = base
        .iter()
        .rev()
        .zip(changed.iter().rev())
        .take_while(|(a, b)| a == b)
        .count();
    let base = &base[..base.len() - suffix];
    let changed = &changed[..changed.len() - suffix];
    if base.is_empty() || changed.is_empty() {
        return Some(vec![Edit {
            range: prefix..prefix + base.len(),
            replacement: changed,
        }]);
    }

    // The trimmed middle normally covers a few lines. Fall back to recovery
    // for more expensive comparisons, including widespread edits to large notes.
    let width = changed.len() + 1;
    let cells = (base.len() + 1).checked_mul(width)?;
    if cells > 256 * 1024 {
        return None;
    }
    let mut lengths = vec![0u16; cells];
    for (i, a) in base.iter().enumerate().rev() {
        for (j, b) in changed.iter().enumerate().rev() {
            let p = i * width + j;
            lengths[p] = if a == b {
                1 + lengths[p + width + 1]
            } else {
                lengths[p + width].max(lengths[p + 1])
            };
        }
    }
    let (mut i, mut j) = (0, 0);
    let mut result = Vec::new();
    while i < base.len() || j < changed.len() {
        let (start, from) = (i, j);
        while i < base.len() || j < changed.len() {
            if i < base.len() && j < changed.len() && base[i] == changed[j] {
                break;
            }
            if j == changed.len()
                || (i < base.len() && lengths[(i + 1) * width + j] >= lengths[i * width + j + 1])
            {
                i += 1;
            } else {
                j += 1;
            }
        }
        if (start, from) != (i, j) {
            if i - start == j - from {
                for offset in 0..i - start {
                    let index = prefix + start + offset;
                    result.push(Edit {
                        range: index..index + 1,
                        replacement: &changed[from + offset..from + offset + 1],
                    });
                }
            } else {
                result.push(Edit {
                    range: prefix + start..prefix + i,
                    replacement: &changed[from..j],
                });
            }
        }
        i += 1;
        j += 1;
    }
    Some(result)
}

fn before(a: &Edit<'_>, b: &Edit<'_>) -> bool {
    a.range.end < b.range.start
        || (a.range.end == b.range.start && !(a.range.is_empty() && b.range.is_empty()))
}

fn ambiguous_boundary(base: &[&str], edit: &Edit<'_>) -> bool {
    let moved = if edit.range.is_empty() {
        edit.replacement
    } else if edit.replacement.is_empty() {
        &base[edit.range.clone()]
    } else {
        return false;
    };
    (edit.range.start > 0 && moved.last() == base.get(edit.range.start - 1))
        || (edit.range.end < base.len() && moved.first() == base.get(edit.range.end))
}

fn merge(base: &str, local: &str, remote: &str) -> Option<String> {
    if local == base || local == remote {
        return Some(remote.into());
    }
    if remote == base {
        return Some(local.into());
    }
    let base = lines(base);
    let local = lines(local);
    let remote = lines(remote);
    let left = edits(&base, &local)?;
    let right = edits(&base, &remote)?;
    if left
        .iter()
        .chain(&right)
        .any(|edit| ambiguous_boundary(&base, edit))
    {
        return None;
    }
    let mut left = left.into_iter().peekable();
    let mut right = right.into_iter().peekable();
    let mut result = String::new();
    let mut at = 0;
    let mut unterminated = false;
    loop {
        let edit = match (left.peek(), right.peek()) {
            (Some(a), Some(b)) if a == b => {
                right.next();
                left.next()
            }
            (Some(a), Some(b)) if before(a, b) => left.next(),
            (Some(a), Some(b)) if before(b, a) => right.next(),
            (Some(_), Some(_)) => return None,
            (Some(_), None) => left.next(),
            (None, Some(_)) => right.next(),
            (None, None) => break,
        }?;
        for line in base[at..edit.range.start].iter().chain(edit.replacement) {
            if unterminated
                || (result.ends_with('\r') && !result.ends_with("\r\n") && *line == "\n")
            {
                return None;
            }
            result.push_str(line);
            unterminated = !line.ends_with(['\n', '\r']);
        }
        at = edit.range.end;
    }
    if at < base.len() && (unterminated || (result.ends_with('\r') && base[at] == "\n")) {
        return None;
    }
    result.extend(base[at..].iter().copied());
    Some(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn independent_changes_preserve_line_endings_in_both_orders() {
        let base = "# Plan\r\n\r\nAlpha\rBeta\nGamma";
        let local = "# Plan\r\n\r\nOne\rBeta\nGamma";
        let remote = "# Plan\r\n\r\nAlpha\rBeta\nThree";
        let expected = "# Plan\r\n\r\nOne\rBeta\nThree";
        assert_eq!(merge(base, local, remote).as_deref(), Some(expected));
        assert_eq!(merge(base, remote, local).as_deref(), Some(expected));
        assert_eq!(
            merge("a\nb\nc\n", "A\nb\nC\n", "A\nB\nc\n").as_deref(),
            Some("A\nB\nC\n")
        );
    }

    #[test]
    fn overlapping_changes_and_competing_insertions_require_recovery() {
        assert_eq!(merge("a\nb\n", "A\nb\n", "B\nb\n"), None);
        assert_eq!(merge("a\n", "a\nb\n", "a\nc\n"), None);
        assert_eq!(merge("a\nb\nc\n", "a\nc\n", "a\nB\nc\n"), None);
        assert_eq!(merge("a\na\n", "a\n", "A\na\n"), None);
    }
}
