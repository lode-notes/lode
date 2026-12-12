use super::*;
use crate::lode_sync::windows_beta::crypto;
use zeroize::Zeroizing;

fn encrypted(project: Uuid, item: Uuid, operation: Uuid, text: &[u8]) -> Vec<u8> {
    crypto::Content::Record {
        project,
        item,
        operation,
        kind: crypto::Kind::Note,
        attachment: None,
    }
    .encrypt(&Zeroizing::new([21; 32]), text)
    .unwrap()
}

#[test]
fn unsent_edits_survive_restart_and_wait_for_quiet_period() {
    let dir = tempfile::tempdir().unwrap();
    let (project, item, first, latest) = (
        Uuid::new_v4(),
        Uuid::new_v4(),
        Uuid::new_v4(),
        Uuid::new_v4(),
    );
    let now = Instant::now();
    let mut queue = Outbox::open(dir.path(), project, now).unwrap();
    for (operation, text, at) in [
        (first, b"first", now),
        (latest, b"final", now + Duration::from_secs(2)),
    ] {
        let ciphertext = encrypted(project, item, operation, text);
        queue
            .stage(
                item,
                operation,
                Kind::Note,
                Base::Revision(0),
                Some(&ciphertext),
                at,
            )
            .unwrap();
    }
    assert!(queue.claim(item, now + DEBOUNCE).unwrap().is_none());
    drop(queue);

    let restarted = now + Duration::from_secs(60);
    let queue = Outbox::open(dir.path(), project, restarted).unwrap();
    assert_eq!(queue.items().unwrap(), [item]);
    assert!(queue.claim(item, restarted).unwrap().is_none());
    let push = queue.claim(item, restarted + DEBOUNCE).unwrap().unwrap();
    assert_eq!(push.id(), latest);
    let ciphertext = STANDARD
        .decode(push.body()["p_ciphertext"].as_str().unwrap())
        .unwrap();
    let decrypted = crypto::Content::Record {
        project,
        item,
        operation: latest,
        kind: crypto::Kind::Note,
        attachment: None,
    }
    .decrypt(&Zeroizing::new([21; 32]), &ciphertext)
    .unwrap();
    assert_eq!(decrypted.as_slice(), b"final");
}

#[test]
fn retries_exact_request_after_restart_and_keeps_followup_until_ack() {
    let dir = tempfile::tempdir().unwrap();
    let (project, item, first, deletion) = (
        Uuid::new_v4(),
        Uuid::new_v4(),
        Uuid::new_v4(),
        Uuid::new_v4(),
    );
    let now = Instant::now();
    let revision = 9_007_199_254_740_993;
    let ciphertext = encrypted(project, item, first, b"note");
    let mut queue = Outbox::open(dir.path(), project, now).unwrap();
    queue
        .stage(
            item,
            first,
            Kind::Note,
            Base::Revision(revision),
            Some(&ciphertext),
            now,
        )
        .unwrap();
    let sent = queue.claim(item, now + DEBOUNCE).unwrap().unwrap().body();
    assert_eq!(sent["p_base_revision"], revision.to_string());
    assert_eq!(sent["p_item_id"], json!(item));
    assert_eq!(sent["p_project_id"], json!(project));
    assert_eq!(sent["p_ciphertext"], STANDARD.encode(ciphertext));
    assert!(queue
        .stage(
            item,
            deletion,
            Kind::Note,
            Base::Revision(revision),
            None,
            now + DEBOUNCE
        )
        .is_err());
    queue
        .stage(
            item,
            deletion,
            Kind::Note,
            Base::After(first),
            None,
            now + DEBOUNCE,
        )
        .unwrap();
    drop(queue); // Server may have accepted the first request before the connection dropped.

    let restarted = now + Duration::from_secs(60);
    let mut queue = Outbox::open(dir.path(), project, restarted).unwrap();
    assert_eq!(queue.claim(item, restarted).unwrap().unwrap().body(), sent);
    assert!(queue.acknowledge(item, deletion, revision + 1).is_err());
    assert!(queue.acknowledge(item, first, revision).is_err());
    assert_eq!(queue.claim(item, restarted).unwrap().unwrap().body(), sent);
    queue.acknowledge(item, first, revision + 1).unwrap();
    assert!(queue.claim(item, restarted).unwrap().is_none());
    let push = queue.claim(item, restarted + DEBOUNCE).unwrap().unwrap();
    assert_eq!(push.id(), deletion);
    assert_eq!(push.body()["p_base_revision"], (revision + 1).to_string());
    assert!(push.body()["p_ciphertext"].is_null());
    queue.acknowledge(item, deletion, revision + 2).unwrap();
    assert!(Outbox::open(dir.path(), project, restarted)
        .unwrap()
        .items()
        .unwrap()
        .is_empty());
}

#[test]
fn invalid_or_misplaced_state_is_not_overwritten() {
    let dir = tempfile::tempdir().unwrap();
    let (project, other, item, op) = (
        Uuid::new_v4(),
        Uuid::new_v4(),
        Uuid::new_v4(),
        Uuid::new_v4(),
    );
    let now = Instant::now();
    let mut queue = Outbox::open(dir.path(), project, now).unwrap();
    assert!(queue
        .stage(item, op, Kind::Note, Base::Revision(0), None, now)
        .is_err());
    assert!(queue
        .stage(
            item,
            op,
            Kind::Note,
            Base::Revision(0),
            Some(b"plain text"),
            now
        )
        .is_err());
    let ciphertext = encrypted(project, item, op, b"valid note");
    queue
        .stage(
            item,
            op,
            Kind::Note,
            Base::Revision(0),
            Some(&ciphertext),
            now,
        )
        .unwrap();
    let other = Outbox::open(dir.path(), other, now).unwrap();
    fs::copy(queue.path(item), other.path(item)).unwrap();
    assert!(other.claim(item, now + DEBOUNCE).is_err());
    fs::write(queue.path(item), b"{incomplete").unwrap();
    assert!(queue
        .stage(
            item,
            op,
            Kind::Note,
            Base::Revision(0),
            Some(&ciphertext),
            now
        )
        .is_err());
    assert_eq!(fs::read(queue.path(item)).unwrap(), b"{incomplete");
}
