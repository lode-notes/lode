import { t } from './i18n.svelte';

// Keep native and worker diagnostics stable at the boundary; translate app-authored
// messages here, leaving OS, tool, and library diagnostics available verbatim.
export function uiErrorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  switch (message) {
    // Project paths and native plugin installation.
    case 'Only Meeting Notes and Tasks and Planning can provide a calendar helper.': return t('Only Meeting Notes and Tasks and Planning can provide a calendar helper.');
    case 'Install this calendar plugin from the official Lode catalog.': return t('Install this calendar plugin from the official Lode catalog.');
    case 'Choose a portable file name or folder name with at most 255 UTF-8 bytes per path segment, including the extension.': return t('Choose a portable file name or folder name with at most 255 UTF-8 bytes per path segment, including the extension.');
    case 'Enter a valid attachment file name.': return t('Enter a valid attachment file name.');
    case 'Enter a valid file name and keep its file type.': return t('Enter a valid file name and keep its file type.');
    case 'Enter a project-relative folder.': return t('Enter a project-relative folder.');
    case 'Choose a regular project folder outside Lode Trash.': return t('Choose a regular project folder outside Lode Trash.');

    // AI model preferences.
    case 'This model does not support the selected thinking level.': return t('This model does not support the selected thinking level.');
    case 'This model does not support the selected response speed.': return t('This model does not support the selected response speed.');
    case 'The provider rejected the request. Try the default thinking level or speed.': return t('The provider rejected the request. Try the default thinking level or speed.');

    // Note properties and previews.
    case 'This property has changed.': return t('This property has changed.');
    case 'A property with that name already exists.': return t('A property with that name already exists.');
    case 'Add nested properties in the source editor.': return t('Add nested properties in the source editor.');
    case 'This preview requires an unencrypted .xlsx workbook.': return t('This preview requires an unencrypted .xlsx workbook.');
    case 'Could not read the worksheet.': return t('Could not read the worksheet.');
    case 'Select a file inside the open project.': return t('Select a file inside the open project.');
    case 'Select the project folder before opening its settings.': return t('Select the project folder before opening its settings.');
    case 'Project settings exceed 360 KiB.': return t('Project settings exceed 360 KiB.');
    case 'The .lode file is not a Lode project settings file.': return t('The .lode file is not a Lode project settings file.');
    case 'Project settings changed on disk.': return t('Project settings changed on disk.');
    case 'Could not lock the note for saving.': return t('Could not lock the note for saving.');

    // Updates and quick capture.
    case 'The available update changed. Check for updates again.': return t('The available update changed. Check for updates again.');
    case 'Close the other Lode windows before restarting to update.': return t('Close the other Lode windows before restarting to update.');
    case 'Wait for the update download to finish.': return t('Wait for the update download to finish.');
    case 'Check for updates again to download the latest release.': return t('Check for updates again to download the latest release.');
    case 'Could not start the update check.': return t('Could not start the update check.');
    case 'Could not reach GitHub. Try again later.': return t('Could not reach GitHub. Try again later.');
    case 'GitHub could not provide release information. Try again later.': return t('GitHub could not provide release information. Try again later.');
    case 'Could not read the release information. Try again later.': return t('Could not read the release information. Try again later.');
    case 'Could not read the release information.': return t('Could not read the release information.');
    case 'Quick Capture requires a workspace window.': return t('Quick Capture requires a workspace window.');

    // Loose files.
    case 'Choose a regular local file.': return t('Choose a regular local file.');
    case 'Open a PDF in this window first.': return t('Open a PDF in this window first.');
    case 'Choose a PDF no larger than 100 MiB.': return t('Choose a PDF no larger than 100 MiB.');
    case 'Open a Word document in this window first.': return t('Open a Word document in this window first.');
    case 'Choose a Word document no larger than 25 MiB.': return t('Choose a Word document no larger than 25 MiB.');
    case 'The selected file moved. Open it again.': return t('The selected file moved. Open it again.');
    case 'Drop the file into Lode again.': return t('Drop the file into Lode again.');
    case 'Use the file picker to attach files larger than 128 MiB.': return t('Use the file picker to attach files larger than 128 MiB.');
    case 'This action requires a workspace window.': return t('This action requires a workspace window.');
    case 'This file is no longer in Recent files.': return t('This file is no longer in Recent files.');
    case 'This project window is no longer open.': return t('This project window is no longer open.');
    case 'Select a file first.': return t('Select a file first.');
    case 'The file is already in a separate window.': return t('The file is already in a separate window.');
    case 'Loose files must be UTF-8 text up to 2 MiB.': return t('Loose files must be UTF-8 text up to 2 MiB.');
    case 'Open the loose file first.': return t('Open the loose file first.');
    case 'This file cannot be edited in Lode.': return t('This file cannot be edited in Lode.');
    case 'Select a supported project attachment.': return t('Select a supported project attachment.');
    case 'The app picker is available on Windows.': return t('The app picker is available on Windows.');
    case 'The app picker closed unexpectedly.': return t('The app picker closed unexpectedly.');
    case 'Open the project in Lode before showing it in the file manager.': return t('Open the project in Lode before showing it in the file manager.');

    // Project ZIPs and backups.
    case 'The ZIP exceeds 512 MiB.': return t('The ZIP exceeds 512 MiB.');
    case 'Open a ZIP preview first.': return t('Open a ZIP preview first.');
    case 'Backup settings are unavailable.': return t('Backup settings are unavailable.');
    case 'Choose a backup destination outside the project folder.': return t('Choose a backup destination outside the project folder.');
    case 'Invalid backup date.': return t('Invalid backup date.');
    case 'Backup schedule not found.': return t('Backup schedule not found.');
    case 'Choose a ZIP file.': return t('Choose a ZIP file.');
    case 'ZIP preview is unavailable.': return t('ZIP preview is unavailable.');
    case 'Backup not found.': return t('Backup not found.');
    case 'Choose a valid name for the new project folder.': return t('Choose a valid name for the new project folder.');
    case 'This ZIP is already being restored.': return t('This ZIP is already being restored.');
    case 'Open the project before setting up backups.': return t('Open the project before setting up backups.');
    case 'A backup is running. Try again when it finishes.': return t('A backup is running. Try again when it finishes.');
    case 'This project already has a backup schedule.': return t('This project already has a backup schedule.');
    case 'Choose a daily or weekly schedule and keep 2 to 99 copies.': return t('Choose a daily or weekly schedule and keep 2 to 99 copies.');
    case 'Project ZIPs cannot include symbolic links or special files.': return t('Project ZIPs cannot include symbolic links or special files.');
    case 'This ZIP has too many files and folders (maximum 20,000).': return t('This ZIP has too many files and folders (maximum 20,000).');
    case 'ZIP entries must be regular files or folders, without symbolic links.': return t('ZIP entries must be regular files or folders, without symbolic links.');
    case 'This project exceeds the 1 GiB unpacked limit.': return t('This project exceeds the 1 GiB unpacked limit.');
    case 'The ZIP has an invalid file size or exceeds the 1 GiB unpacked limit.': return t('The ZIP has an invalid file size or exceeds the 1 GiB unpacked limit.');
    case 'The project folder is unavailable.': return t('The project folder is unavailable.');
    case 'Project contains a filename that is not UTF-8.': return t('Project contains a filename that is not UTF-8.');
    case 'This project has too many files and folders (maximum 20,000).': return t('This project has too many files and folders (maximum 20,000).');
    case 'Open the project before exporting it.': return t('Open the project before exporting it.');
    case 'Choose a file name ending in .zip.': return t('Choose a file name ending in .zip.');
    case 'Choose a destination folder.': return t('Choose a destination folder.');
    case 'Choose a ZIP file name.': return t('Choose a ZIP file name.');

    // Git clone, import, and recovery.
    case 'Install Git, then reopen Lode.': return t('Install Git, then reopen Lode.');
    case 'The remote has too many branches to list.': return t('The remote has too many branches to list.');
    case 'Git could not read or recover this commit history.': return t('Git could not read or recover this commit history.');
    case 'Git could not reach the remote. Check the address, branch, and credentials.': return t('Git could not reach the remote. Check the address, branch, and credentials.');
    case 'The Git request timed out.': return t('The Git request timed out.');
    case 'Git checked out a tag. Choose a branch from the branch list.': return t('Git checked out a tag. Choose a branch from the branch list.');
    case 'Choose a branch from the branch list.': return t('Choose a branch from the branch list.');
    case 'Git checked out a different branch. List the branches and try again.': return t('Git checked out a different branch. List the branches and try again.');
    case 'The branch has no checkout. List the remote branches and choose one.': return t('The branch has no checkout. List the remote branches and choose one.');
    case 'Enter an HTTPS or SSH Git remote without credentials in the URL.': return t('Enter an HTTPS or SSH Git remote without credentials in the URL.');
    case 'Enter a valid new folder name.': return t('Enter a valid new folder name.');
    case 'A file or folder already has that name. Choose a new name.': return t('A file or folder already has that name. Choose a new name.');
    case 'Enter a branch name or leave it blank.': return t('Enter a branch name or leave it blank.');
    case 'Choose a clone outside the original project folder.': return t('Choose a clone outside the original project folder.');
    case 'The destination changed during clone.': return t('The destination changed during clone.');
    case 'The project path must be UTF-8.': return t('The project path must be UTF-8.');
    case 'The project has too many nested folders.': return t('The project has too many nested folders.');
    case 'The project has a non-UTF-8 filename.': return t('The project has a non-UTF-8 filename.');
    case 'The project exceeds 20,000 paths.': return t('The project exceeds 20,000 paths.');
    case 'Import review exceeds 1 GiB.': return t('Import review exceeds 1 GiB.');
    case 'Choose a clone with space for a recovery folder.': return t('Choose a clone with space for a recovery folder.');
    case 'The source file changed. Refresh the review.': return t('The source file changed. Refresh the review.');
    case 'Open the source project and create a clone first.': return t('Open the source project and create a clone first.');
    case 'The project folder changed. Open it again.': return t('The project folder changed. Open it again.');
    case 'Choose a Git clone as the destination.': return t('Choose a Git clone as the destination.');
    case 'The files changed. Refresh the review.': return t('The files changed. Refresh the review.');
    case 'Commit recovery needs a readable .git folder.': return t('Commit recovery needs a readable .git folder.');
    case 'This repository uses settings that Lode cannot use for commit recovery.': return t('This repository uses settings that Lode cannot use for commit recovery.');
    case 'Git metadata has too many nested folders.': return t('Git metadata has too many nested folders.');
    case 'Commit recovery needs a full repository with its own Git objects.': return t('Commit recovery needs a full repository with its own Git objects.');

    // Project Terminal.
    case 'The terminal is closed.': return t('The terminal is closed.');
    case 'Invalid terminal dimensions.': return t('Invalid terminal dimensions.');
    case 'Open a local project before starting a terminal.': return t('Open a local project before starting a terminal.');
    case 'Choose an existing folder inside the open project.': return t('Choose an existing folder inside the open project.');
    case 'Open the terminal from a project window.': return t('Open the terminal from a project window.');
    case 'The starting folder changed. Choose the folder again.': return t('The starting folder changed. Choose the folder again.');
    case 'This project window already has an open terminal.': return t('This project window already has an open terminal.');
    case 'Terminal input exceeds 1 MiB.': return t('Terminal input exceeds 1 MiB.');
  }

  const updateDownload = /^Could not download and verify the update\. ([\s\S]*)$/u.exec(message);
  if (updateDownload) return t('Could not download and verify the update. {reason}', { reason: updateDownload[1] });
  const updateCheck = /^Could not check for updates\. ([\s\S]*)$/u.exec(message);
  if (updateCheck) return t('Could not check for updates. {reason}', { reason: updateCheck[1] });
  const updateInstall = /^Could not install the update\. ([\s\S]*)$/u.exec(message);
  if (updateInstall) return t('Could not install the update. {reason}', { reason: updateInstall[1] });

  const unsupportedPath = /^Unsupported path: ([\s\S]*)$/u.exec(message);
  if (unsupportedPath) return t('Unsupported path: {path}', { path: unsupportedPath[1] });
  const caseConflict = /^Paths differ only by case: ([\s\S]*)$/u.exec(message);
  if (caseConflict) return t('Paths differ only by case: {path}', { path: caseConflict[1] });
  const unsupportedZipPath = /^ZIP contains an unsupported project path: ([\s\S]*)$/u.exec(message);
  if (unsupportedZipPath) return t('ZIP contains an unsupported project path: {path}', { path: unsupportedZipPath[1] });
  const duplicateZipPath = /^ZIP contains a duplicate path: ([\s\S]*)$/u.exec(message);
  if (duplicateZipPath) return t('ZIP contains a duplicate path: {path}', { path: duplicateZipPath[1] });
  const zipConflict = /^ZIP contains conflicting paths: ([\s\S]*)$/u.exec(message);
  if (zipConflict) return t('ZIP contains conflicting paths: {path}', { path: zipConflict[1] });
  const projectConflict = /^Project contains conflicting paths: ([\s\S]*)$/u.exec(message);
  if (projectConflict) return t('Project contains conflicting paths: {path}', { path: projectConflict[1] });
  const archiveRead = /^Cannot read ([\s\S]+?): ([\s\S]*)$/u.exec(message);
  if (archiveRead) return t('Cannot read {path}: {reason}', { path: archiveRead[1], reason: archiveRead[2] });
  const archiveWrite = /^Cannot archive ([\s\S]+?): ([\s\S]*)$/u.exec(message);
  if (archiveWrite) return t('Cannot archive {path}: {reason}', { path: archiveWrite[1], reason: archiveWrite[2] });
  const archiveChanged = /^File changed while being archived: ([\s\S]*)$/u.exec(message);
  if (archiveChanged) return t('File changed while being archived: {path}', { path: archiveChanged[1] });
  const backupDestination = /^Cannot open backup destination ([\s\S]+?): ([\s\S]*)$/u.exec(message);
  if (backupDestination) return t('Cannot open backup destination {path}: {reason}', { path: backupDestination[1], reason: backupDestination[2] });
  const backupProject = /^Cannot open project folder ([\s\S]+?): ([\s\S]*)$/u.exec(message);
  if (backupProject) return t('Cannot open project folder {path}: {reason}', { path: backupProject[1], reason: backupProject[2] });
  const backupCleanup = /^Cannot remove old backup ([\s\S]+?): ([\s\S]*)$/u.exec(message);
  if (backupCleanup) return t('Cannot remove old backup {path}: {reason}', { path: backupCleanup[1], reason: backupCleanup[2] });
  const restoreFolder = /^Cannot create new folder ([\s\S]+?): ([\s\S]*)$/u.exec(message);
  if (restoreFolder) return t('Cannot create new folder {path}: {reason}', { path: restoreFolder[1], reason: restoreFolder[2] });
  const limit = /^The file exceeds the (\d+) KiB limit\.$/u.exec(message);
  if (limit) return t('The file exceeds the {size} KiB limit.', { size: limit[1] });
  const cloneLeftFolder = /^([\s\S]+) Git left a folder at ([\s\S]+)\.$/u.exec(message);
  if (cloneLeftFolder) return t('{reason} Git left a folder at {path}.', { reason: cloneLeftFolder[1], path: cloneLeftFolder[2] });
  return message;
}
