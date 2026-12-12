use super::*;
use base64::engine::general_purpose::STANDARD;

const PASSPHRASE: &str = "correct café horse";

fn bytes<const N: usize>(start: u8) -> [u8; N] {
    std::array::from_fn(|n| start + n as u8)
}

#[test]
fn matches_independent_argon2id_aes_gcm_vectors() {
    // Derived independently using Python argon2-cffi and cryptography AESGCM.
    let project = Uuid::from_bytes(bytes(0));
    let key = Zeroizing::new(bytes(32));
    let recover = Zeroizing::new(bytes(64));
    let envelope = wrap(
        project,
        PASSPHRASE,
        &key,
        &recover,
        bytes(16),
        bytes(0),
        bytes(12),
    )
    .unwrap();
    assert_eq!(STANDARD.encode(&envelope), "TERLRQEQERITFBUWFxgZGhscHR4fAAECAwQFBgcICQoL+EejmWp2x9Fi2NfHXc8t5UFOAcVKxqtUewklZ76fJfQ0N/C9T4k/FwYSbOPaFQeDDA0ODxAREhMUFRYX5VNc8hyo1XhBEmRlJM+lBuwsgstOd4d3lqH39lL5n75MQSvCZ7ljpKif7EPAdITg");
    assert_eq!(
        *unlock(project, &envelope, Unlock::Passphrase(PASSPHRASE)).unwrap(),
        *key
    );
    let recovery = format!(
        "{RECOVERY_PREFIX}{}",
        URL_SAFE_NO_PAD.encode(recover.as_ref())
    );
    assert_eq!(
        *unlock(project, &envelope, Unlock::Recovery(&recovery)).unwrap(),
        *key
    );

    let ciphertext = STANDARD
        .decode("TERTQwEYGRobHB0eHyAhIiMvGzLvKjO5lfuZCDxue8FmUKIKLCOESKwahzVZzLfp")
        .unwrap();
    let record = Content::Record {
        project,
        item: Uuid::from_bytes(bytes(16)),
        operation: Uuid::from_bytes(bytes(32)),
        kind: Kind::Note,
        attachment: None,
    };
    assert_eq!(
        record.decrypt(&key, &ciphertext).unwrap().as_slice(),
        b"Private/Note.md"
    );
}

#[test]
fn rejects_wrong_secrets_and_tampering() {
    let project = Uuid::new_v4();
    let (key, mut envelope, recovery) = new_project(project, PASSPHRASE).unwrap();
    assert!(new_project(project, " short       ").is_err());
    assert!(unlock(project, &envelope, Unlock::Passphrase("incorrect password")).is_err());
    assert!(unlock(Uuid::new_v4(), &envelope, Unlock::Recovery(&recovery)).is_err());
    let blob = |item| Content::Blob {
        project,
        item,
        attachment: Uuid::nil(),
    };
    let item = Uuid::new_v4();
    let data = b"local image bytes";
    let mut sealed = blob(item).encrypt(&key, data).unwrap();
    assert_ne!(
        sealed[5..17],
        blob(item).encrypt(&key, data).unwrap()[5..17]
    );
    assert_eq!(blob(item).decrypt(&key, &sealed).unwrap().as_slice(), data);
    assert!(blob(Uuid::new_v4()).decrypt(&key, &sealed).is_err());
    *sealed.last_mut().unwrap() ^= 1;
    assert!(blob(item).decrypt(&key, &sealed).is_err());
    *envelope.last_mut().unwrap() ^= 1;
    assert!(unlock(project, &envelope, Unlock::Recovery(&recovery)).is_err());
    envelope[4] = 2;
    assert_eq!(
        unlock(project, &envelope, Unlock::Recovery(&recovery)).err(),
        Some("Unsupported Lode Sync project key envelope.")
    );
}
