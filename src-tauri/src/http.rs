pub(crate) fn client_builder() -> reqwest::ClientBuilder {
    let builder = reqwest::Client::builder();
    // Android does not supply OpenSSL to NDK apps. Use a Rust TLS backend with
    // the public CA set rather than relying on an uninitialized Java verifier.
    #[cfg(target_os = "android")]
    #[allow(deprecated)] // ring uses classical TLS; no requirement for post-quantum TLS here.
    let builder = builder.tls_backend_preconfigured(
        rustls::ClientConfig::builder_with_provider(
            rustls::crypto::ring::default_provider().into(),
        )
        .with_safe_default_protocol_versions()
        .expect("supported TLS versions")
        .with_root_certificates(rustls::RootCertStore {
            roots: webpki_roots::TLS_SERVER_ROOTS.to_vec(),
        })
        .with_no_client_auth(),
    );
    builder
}
