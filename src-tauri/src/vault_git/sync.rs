use super::{check_oid, check_writable, utf8, Repo, Result, Status};
use serde::{Deserialize, Serialize};

#[derive(Debug, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncTarget {
    branch: String,
    upstream: String,
    remote: String,
    remote_ref: String,
    tracking_ref: String,
    url: String,
}

impl Repo<'_> {
    pub(super) fn sync_target(&self) -> Result<SyncTarget> {
        self.target(&self.status()?)
    }

    fn target(&self, status: &Status) -> Result<SyncTarget> {
        check_writable(status)?;
        let upstream = status
            .upstream
            .clone()
            .ok_or("Configure a remote upstream for this branch in Git before syncing.")?;
        let branch_ref = format!("refs/heads/{}", status.branch);
        let fields = utf8(self.read(&[
            "for-each-ref",
            "--format=%(refname)%00%(upstream:remotename)%00%(upstream:remoteref)%00%(upstream)",
            "--",
            &branch_ref,
        ])?)?;
        let [current, remote, remote_ref, tracking_ref] = fields
            .trim_end_matches(['\r', '\n'])
            .split('\0')
            .collect::<Vec<_>>()[..]
        else {
            return Err("Could not read the branch’s upstream configuration.".into());
        };
        if current != branch_ref
            || remote.is_empty()
            || remote == "."
            || remote.starts_with('-')
            || !remote_ref.starts_with("refs/heads/")
            || !tracking_ref.starts_with("refs/remotes/")
        {
            return Err("Configure a remote branch as the upstream before syncing.".into());
        }
        let url = self.remote_url(remote, false)?;
        if self.remote_url(remote, true)? != url {
            return Err(
                "Sync requires the upstream remote to use the same URL for fetch and push.".into(),
            );
        }
        #[cfg(test)]
        let file_remote = self.allow_file_remote;
        #[cfg(not(test))]
        let file_remote = false;
        if !file_remote && !is_sync_url(&url) {
            return Err("Sync requires an HTTPS or SSH remote. Store credentials in Git’s credential manager or SSH configuration.".into());
        }
        Ok(SyncTarget {
            branch: status.branch.clone(),
            upstream,
            remote: remote.into(),
            remote_ref: remote_ref.into(),
            tracking_ref: tracking_ref.into(),
            url,
        })
    }

    fn remote_url(&self, remote: &str, push: bool) -> Result<String> {
        let mut args = vec!["remote", "get-url", "--all"];
        if push {
            args.push("--push");
        }
        args.extend(["--", remote]);
        let urls = utf8(self.read(&args)?)?;
        let url = urls.trim_end_matches(['\r', '\n']);
        if url.is_empty() || url.contains(['\r', '\n']) {
            return Err(
                "Sync requires exactly one fetch URL and one push URL for the upstream remote."
                    .into(),
            );
        }
        Ok(url.into())
    }

    pub(super) fn sync(&self, expected: &SyncTarget) -> Result<&'static str> {
        let before = self.status()?;
        let target = self.target(&before)?;
        if &target != expected {
            return Err("The branch or remote changed. Reopen the sync confirmation.".into());
        }
        let local = clean_head(&before)?;
        self.read(&[
            "fetch",
            "--no-tags",
            "--no-prune",
            "--no-recurse-submodules",
            "--no-write-fetch-head",
            "--refmap=",
            "--",
            &target.remote,
            &format!("{}:{}", target.remote_ref, target.tracking_ref),
        ])?;
        self.check_config()?;
        let current = self.status()?;
        if clean_head(&current)? != local || self.target(&current)? != target {
            return Err(
                "The branch or remote changed during fetch. Refresh and sync again.".into(),
            );
        }
        let remote = utf8(self.read(&[
            "rev-parse",
            "--verify",
            &format!("{}^{{commit}}", target.tracking_ref),
        ])?)?;
        let remote = remote.trim();
        check_oid(remote)?;
        let counts = utf8(self.read(&[
            "rev-list",
            "--left-right",
            "--count",
            &format!("{local}...{remote}"),
            "--",
        ])?)?;
        match counts.trim().split_once('\t') {
            Some(("0", "0")) => Ok("Already up to date."),
            Some(("0", _)) => {
                self.read(&["merge", "--ff-only", "--no-edit", "--no-autostash", "--no-verify-signatures",
                    "--no-overwrite-ignore", remote])?;
                Ok("Pulled upstream changes.")
            }
            Some((_, "0")) => {
                self.read(&["push", "--no-follow-tags", "--no-signed", "--recurse-submodules=no",
                    "--", &target.remote, &format!("{local}:{}", target.remote_ref)])?;
                Ok("Pushed local commits.")
            }
            Some(_) => Err("Local and upstream histories have diverged. Reconcile them in Git, then refresh the panel.".into()),
            None => Err("Could not compare local and upstream history.".into()),
        }
    }
}

fn clean_head(status: &Status) -> Result<&str> {
    check_writable(status)?;
    if !status.changes.is_empty() {
        return Err("Commit or set aside all project changes before syncing.".into());
    }
    status
        .head
        .as_deref()
        .ok_or_else(|| "Create a commit before syncing.".into())
}

fn is_sync_url(url: &str) -> bool {
    if let Some((scheme, _)) = url.split_once("://") {
        return reqwest::Url::parse(url).is_ok_and(|parsed| {
            parsed.host_str().is_some()
                && parsed.password().is_none()
                && parsed.query().is_none()
                && parsed.fragment().is_none()
                && (scheme == "ssh" || (scheme == "https" && parsed.username().is_empty()))
        });
    }
    // Git also accepts SSH remotes in scp syntax, such as git@example.org:notes.git.
    url.split_once(':').is_some_and(|(host, path)| {
        host.len() > 1
            && !host.starts_with('-')
            && !host.contains(['/', '\\', ' '])
            && !url.contains("::")
            && !path.is_empty()
    })
}
