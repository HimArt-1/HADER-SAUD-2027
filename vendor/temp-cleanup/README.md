# Temporary-file cleanup compatibility adapter

This private package replaces **only `temp@0.9.x`'s `rimraf` dependency**, used
by `electron-winstaller` in the desktop build toolchain. `temp` still requests
`rimraf@~2.6.2`, which pulls in the unsupported callback-based `glob@7`.
Replacing that glob with modern glob directly breaks the caller's API.

The adapter implements the two signatures actually used by `temp`:

- `rimraf(absolutePath, { maxBusyTries }, callback)`
- `rimraf.sync(absolutePath, { maxBusyTries })`

Both use Node's `fs.rm`/`fs.rmSync` with recursive, force and retry options.
Paths are literal: no glob expansion or shell execution is performed. Filesystem
roots and relative paths are rejected; symlinks themselves are removed without
following them. This is not a general-purpose rimraf implementation or CLI.

The root development dependency supplies the local package under the `rimraf`
name so npm can hoist it. The scoped `temp` override references that dependency.
The lockfile must contain `node_modules/rimraf -> vendor/temp-cleanup` with no
absolute machine-specific paths. The adapter is build tooling, not shipped UI code.

`npm run test:dependencies` exercises the real Windows installer temp helper,
asynchronous and synchronous cleanup, literal glob characters, symlinks and path
validation, plus ASAR, tar and Workbox compatibility. The CI workflow runs it.

Remove this adapter, its root development dependency and scoped override once
the upstream desktop toolchain stops depending on the legacy temp/rimraf chain.
