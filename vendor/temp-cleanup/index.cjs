'use strict';

// Only the literal-path callback/sync API used by temp@0.9.x is supported.
const fs = require('node:fs');
const path = require('node:path');

function optionsFor(target, options = {}) {
  if (typeof target !== 'string' || !path.isAbsolute(target)
      || path.resolve(target) === path.parse(target).root) {
    throw new TypeError('Temporary cleanup requires an absolute, non-root path');
  }
  return { recursive: true, force: true, maxRetries: options.maxBusyTries ?? 3 };
}

function cleanup(target, options, callback) {
  if (typeof options === 'function') {
    callback = options;
    options = {};
  }
  if (typeof callback !== 'function') {
    throw new TypeError('Temporary cleanup requires a callback');
  }
  let rmOptions;
  try {
    rmOptions = optionsFor(target, options);
  } catch (error) {
    process.nextTick(callback, error);
    return;
  }
  fs.rm(target, rmOptions, callback);
}

cleanup.sync = function cleanupSync(target, options) {
  fs.rmSync(target, optionsFor(target, options));
};

module.exports = cleanup;
