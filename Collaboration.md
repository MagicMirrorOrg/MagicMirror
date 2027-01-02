# Collaboration

This document describes how collaborators of this repository should work together.

## Pull Requests

### Target branch `develop`

- never merge your own PRs
- never merge without someone having approved (approving and merging by the same person is allowed)
- wait for all approvals requested (or the author decides something different in the comments)
- PRs into `develop` should use **Squash and merge**

### Target branch `master`

- merge to `master` only for releases or other urgent issues (update notification is only triggered by tags)
- merges to `master` should be tagged with the `mastermerge` label so that the test runs through
- use **Create a merge commit** for every release PR from `develop` to `master`

## Issues

- "real" issues are closed if the problem is solved and the fix is released
- unrelated issues (e.g. related to a third-party module) are closed immediately with a comment to open an issue in the module repository or to discuss this further in the forum or Discord

## Releases

Set `<central-remote>` to the local remote for the relevant central
`MagicMirrorOrg` repository and `<fork-remote>` to the remote for your fork.
Run `git remote -v` to check both. If the central repository is not configured,
add it with a local name such as `upstream`:

```bash
git remote add upstream https://github.com/MagicMirrorOrg/MagicMirror.git
```

For the documentation repository, use its repository URL instead. Replace
`<central-remote>` and `<fork-remote>` in all commands below with the names
shown by `git remote -v`.

Releases are done by:

- @rejas
- @sdetweil
- @khassel or
- @KristjanESPERANTO

### Pre-Deployment Steps

- [ ] update dependencies (a few days before)

### Deployment Steps

- [ ] sync your fork with the central `develop` branch:
  - [ ] run `git fetch <central-remote> develop && git switch develop && git merge <central-remote>/develop`
  - [ ] push the result with `git push <fork-remote> develop`
- [ ] create `prep-release` branch from `develop`
  - [ ] update `package.json` and `package-lock.json` to reflect correct version number `2.xx.0`
  - [ ] install all development and browser dependencies with `node --run install-mm:dev`
  - [ ] run `node --run test:lint` and `node --run test`
  - [ ] if `node --run test` reports a missing Playwright browser, run `npx playwright install --with-deps chromium` and retry
  - [ ] commit and push all changes
  - [ ] create pull request from `prep-release` to `develop` branch with title `Prepare Release 2.xx.0`
  - [ ] after successful test run via GitHub Actions: merge pull request to `develop`
- [ ] review the content of the automatically generated draft release named `unreleased`
  - [ ] check contributor names
  - [ ] check auto-generated minimum Node.js version and adjust it for better readability if necessary
  - [ ] check that generated entries appear under the correct category, such as features, fixes, or dependencies; move or edit entries when the generated category is wrong
  - [ ] change release name to `v2.xx.0`
  - [ ] save as draft
  - [ ] copy the release body for use in the release PR description
- [ ] after successful test run via GitHub Actions: create pull request from `develop` to `master` branch
  - [ ] add label `mastermerge`
  - [ ] title of the PR is `Release 2.xx.0`
  - [ ] description of the PR is the body of the draft release with name `v2.xx.0`
- [ ] review all `github-code-quality` / CodeQL review comments in the release PR (these comments are triggered automatically)
  - [ ] triage findings: if non-critical, continue the release; if critical and unclear, check with other maintainers and postpone the release if needed
  - [ ] if a finding is a false positive, dismiss it in the CodeQL alert with a short explanation
- [ ] if the new PR shows merge conflicts:
  - [ ] run `git fetch <central-remote> master`
  - [ ] on `develop`, run `git merge FETCH_HEAD` to reproduce the conflicts locally
  - [ ] if the merge completes without conflicts, push the merge commit and retry the release PR
  - [ ] inspect every conflicting file and verify that `master` contains no missing hotfix
  - [ ] if a hotfix or another missing change exists, resolve the regular merge with the relevant maintainer, commit, and push
  - [ ] if every `master` change is already present in `develop`, run `git merge --abort && git merge -s ours FETCH_HEAD && git push <fork-remote> develop`
- [ ] after PR tests run without issues, select **Create a merge commit** and merge the PR
- [ ] edit draft release with name `v2.xx.0`
  - [ ] set corresponding version tag `v2.xx.0` (with `Select tag` and then `Create new tag`)
  - [ ] update release link in `Compare to previous Release` by replacing `develop` with the new tag `v2.xx.0`
  - [ ] publish the release (button at the bottom)

### Draft new development release

- [ ] check out `develop` branch
- [ ] run `git fetch <central-remote> master && git merge FETCH_HEAD && git push <fork-remote> develop` to merge `master` into `develop`
- [ ] update `package.json` and `package-lock.json` to reflect correct version number `2.xx.0-develop`
- [ ] commit and push `develop` branch
- [ ] if the new release will be in January, update the year in `LICENSE.md`

### After release

#### Documentation repository

- [ ] on the `develop` branch, update `package.json` and `package-lock.json` to reflect correct version number `2.xx.0`, commit the changes with message `Prepare Release 2.xx.0` and push the commit
- [ ] create a pull request from `develop` to `master` with title `Release v2.xx.0`
- [ ] after successful test run via GitHub Actions: select **Create a merge commit** and merge the pull request to `master`
- [ ] verify the updated documentation site is live
- [ ] create/publish a release in the documentation repository for the same version (`v2.xx.0`)
- [ ] on `develop`, run `git fetch <central-remote> master && git merge FETCH_HEAD && git push <fork-remote> develop`
- [ ] update `package.json` and `package-lock.json` in the `develop` branch to reflect the next version number `2.xx.0-develop`
- [ ] commit and push `develop` branch

#### npm

- [ ] publish new version on [npm](https://www.npmjs.com/package/magicmirror)
  - [ ] use a clean environment (e.g. container)
  - [ ] clone this repository with the new `master` branch and `cd` into the local repository directory
  - [ ] **Method 1 (recommended): With browser and 2FA**
    - [ ] execute `npm login` which will open a browser window
    - [ ] log in with your npm credentials and enter your 2FA code
    - [ ] execute `npm publish`
  - [ ] **Method 2 (fallback for headless environments): With token (bypasses 2FA)**
    - [ ] ⚠️ Note: This method bypasses 2FA and should only be used when a browser is not available
    - [ ] go to `https://www.npmjs.com/settings/<username>/tokens/` and click `generate new token`
    - [ ] enable `Bypass two-factor authentication (2FA)` and under `Packages and scopes` give `Read and write` permission to the `magicmirror` package, press `Generate token`
    - [ ] execute:

      ```bash
      NPM_TOKEN="npm_xxxxxx"
      npm set "//registry.npmjs.org/:_authToken=$NPM_TOKEN"
      npm publish
      ```

#### Housekeeping

- [ ] publish release notes with a link to the GitHub release on the forum in a new locked topic (use edit release on GitHub to copy the content with Markdown syntax)
- [ ] close all issues with label `ready (coming with next release)` in both repositories
