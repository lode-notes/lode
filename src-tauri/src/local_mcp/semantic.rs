use super::{
    index::{Note, Snapshot},
    vault::Vault,
};
use crate::search_embeddings::{search_embedding_digest, search_embeddings};
use std::{sync::Arc, time::Duration};

const BATCH: usize = 16;
const VECTOR_BYTES: usize = 128 * 1024 * 1024;

pub(super) struct Embeddings {
    pub digest: Arc<str>,
    pub vectors: Vec<Vec<i8>>,
}

pub(super) fn quantize(vector: &[f32]) -> Vec<i8> {
    let scale = vector
        .iter()
        .fold(0.0_f32, |max, value| max.max(value.abs()));
    if scale == 0.0 {
        return vec![0; vector.len()];
    }
    vector
        .iter()
        .map(|value| (value / scale * 127.0).round() as i8)
        .collect()
}

pub(super) fn cosine(a: &[i8], b: &[i8]) -> Option<f32> {
    if a.len() != b.len() {
        return None;
    }
    let (dot, a_squared, b_squared) = a.iter().zip(b).fold((0, 0, 0), |(dot, aa, bb), (&a, &b)| {
        let (a, b) = (i32::from(a), i32::from(b));
        (dot + a * b, aa + a * a, bb + b * b)
    });
    (a_squared > 0 && b_squared > 0)
        .then(|| dot as f32 / (a_squared as f32 * b_squared as f32).sqrt())
}

pub(super) async fn maintain(vault: Arc<Vault>, model: String) {
    loop {
        let response =
            tokio::time::timeout(Duration::from_secs(5), search_embedding_digest(&model)).await;
        if let Ok(Ok(digest)) = response {
            let read_vault = vault.clone();
            if let Ok(Ok(snapshot)) =
                tokio::task::spawn_blocking(move || read_vault.index.snapshot(&read_vault, None))
                    .await
            {
                let _ = populate(&vault, &snapshot, &model, digest.into()).await;
            }
        }
        tokio::time::sleep(Duration::from_secs(5)).await;
    }
}

async fn populate(
    vault: &Vault,
    snapshot: &Snapshot,
    model: &str,
    digest: Arc<str>,
) -> Result<(), String> {
    let mut used = 0;
    let mut width = 0;
    for note in snapshot.notes.values() {
        let mut cache = note.embeddings.lock().unwrap();
        if let Some(entry) = cache.as_ref() {
            if entry.digest != digest {
                *cache = None;
            } else {
                for vector in &entry.vectors {
                    width = width.max(vector.len());
                    used += vector.len();
                }
            }
        }
    }
    let mut batch = Vec::with_capacity(BATCH);
    'notes: for (path, note) in &snapshot.notes {
        let mut next = note
            .embeddings
            .lock()
            .unwrap()
            .as_ref()
            .map_or(0, |entry| entry.vectors.len());
        while next < note.passages.len() {
            if used + width * (batch.len() + 1) > VECTOR_BYTES {
                break 'notes;
            }
            batch.push((path.as_str(), note.as_ref(), next));
            next += 1;
            if batch.len() == BATCH {
                embed_batch(vault, model, &digest, &batch, &mut used, &mut width).await?;
                batch.clear();
            }
        }
    }
    if !batch.is_empty() {
        embed_batch(vault, model, &digest, &batch, &mut used, &mut width).await?;
    }
    Ok(())
}

async fn embed_batch(
    vault: &Vault,
    model: &str,
    digest: &Arc<str>,
    batch: &[(&str, &Note, usize)],
    used: &mut usize,
    width: &mut usize,
) -> Result<(), String> {
    let mut last = "";
    for (path, note, _) in batch {
        if *path != last && !vault.note_is_current(path, &note.stamp) {
            return Err("Shared notes changed while indexing.".into());
        }
        last = path;
    }
    let result = search_embeddings(
        model.into(),
        batch
            .iter()
            .map(|(_, note, index)| note.source[note.passages[*index].clone()].to_owned())
            .collect(),
    )
    .await?;
    if result.digest != digest.as_ref() {
        return Err("The local embedding model changed.".into());
    }
    for ((_, note, _), vector) in batch.iter().zip(result.embeddings) {
        *width = vector.len();
        *used += *width;
        note.embeddings
            .lock()
            .unwrap()
            .get_or_insert_with(|| Embeddings {
                digest: digest.clone(),
                vectors: Vec::new(),
            })
            .vectors
            .push(quantize(&vector));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn local_mcp_index_semantic_scores_distinguish_parallel_and_unrelated_passages() {
        let query = quantize(&[3.0, 4.0]);
        assert!(cosine(&query, &quantize(&[6.0, 8.0])).unwrap() > 0.99);
        assert!(cosine(&query, &quantize(&[4.0, -3.0])).unwrap().abs() < 0.02);
        assert_eq!(cosine(&query, &[0, 0]), None);
    }
}
