/**
 * EVERY NETLIFY FUNCTION MUST BUNDLE THE WAY NETLIFY BUNDLES IT.
 *
 * netlify.toml asks for node_bundler = "esbuild", and Netlify's esbuild step writes
 * CommonJS - even for a .mjs entry. CommonJS cannot hold a top-level await, so one
 * anywhere in a function's import graph makes the bundle fail. Netlify does not fail
 * the deploy when that happens: it ships the function unbundled behind a CommonJS shim,
 * and the function dies on its first call with ERR_REQUIRE_ESM.
 *
 * That is what happened on 2026-12-01. server/operations.js had started importing
 * scripts/repair-skipped-week.mjs, whose command line awaited at the top level, and every
 * function that imports operations.js - the weekly clock, the stats and injury pulls, the
 * league checker and the api behind every screen - was dead from the deploy onwards. The
 * homepage read the failure as "you are in no leagues", and the deploy itself showed
 * green. Nothing else in the suite bundles the functions, so nothing else would notice.
 *
 * So this builds each one exactly that way and fails on any esbuild ERROR. Warnings are
 * allowed: server/feed/fixture.js reads import.meta.url, which is empty in CommonJS, and
 * is only ever used against a local database.
 */

import { describe, it, expect } from "vitest";
import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FUNCTIONS = path.join(ROOT, "netlify", "functions");
const entries = fs.readdirSync(FUNCTIONS).filter((f) => /\.(m?js)$/.test(f));

describe("netlify functions bundle as CommonJS", () => {
  it("finds the functions", () => {
    expect(entries).toContain("api.mjs");
    expect(entries).toContain("run-cycle-scheduled.mjs");
  });

  for (const entry of entries) {
    it(entry, async () => {
      let errors = [];
      try {
        const out = await build({
          entryPoints: [path.join(FUNCTIONS, entry)],
          bundle: true,
          platform: "node",
          target: "node22",
          format: "cjs",
          write: false,
          logLevel: "silent",
        });
        errors = out.errors;
      } catch (e) {
        errors = e.errors ?? [{ text: String(e) }];
      }
      expect(errors.map((e) => (e.location ? e.location.file + ": " : "") + e.text)).toEqual([]);
    }, 30000);
  }
});

describe("server/ never imports from scripts/", () => {
  /* A script is a command line: it reads process.argv and may await at the top level.
   * Shared logic belongs in server/, with the script as a thin wrapper around it. */
  it("holds for every file", () => {
    const offenders = [];
    const walk = (dir) => {
      for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, f.name);
        if (f.isDirectory()) walk(p);
        else if (/\.(m?js)$/.test(f.name) && /from\s+["'][./]*\/?scripts\//.test(fs.readFileSync(p, "utf8"))) {
          offenders.push(path.relative(ROOT, p));
        }
      }
    };
    walk(path.join(ROOT, "server"));
    walk(FUNCTIONS);
    expect(offenders).toEqual([]);
  });
});
