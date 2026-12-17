#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const root = path.resolve(__dirname, "..");
const errors = [];
let checks = 0;

function check(condition, message) {
    checks += 1;
    if (!condition) errors.push(message);
}

function readJson(name) {
    const file = path.join(root, name);
    try {
        return JSON.parse(fs.readFileSync(file, "utf8"));
    } catch (error) {
        errors.push(`${name}: ${error.message}`);
        return {};
    }
}

function resolvePluginFile(relative, label) {
    check(typeof relative === "string" && relative.length > 0, `${label} must be a non-empty string`);
    if (typeof relative !== "string" || relative.length === 0) return null;
    check(!path.isAbsolute(relative) && !relative.split(/[\\/]/).includes(".."), `${label} must be a relative path inside the plugin: ${relative}`);
    const resolved = path.resolve(root, relative);
    check(resolved === root || resolved.startsWith(root + path.sep), `${label} escapes the plugin directory: ${relative}`);
    check(fs.existsSync(resolved) && fs.statSync(resolved).isFile(), `${label} does not exist: ${relative}`);
    return resolved;
}

const ALLOWED_PERMISSIONS = new Set([
    "systeminfo", "fs:read", "fs:write", "terminal:write",
    "network", "settings", "secrets", "gpu"
]);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

const manifest = readJson("plugin.json");
const pkg = readJson("package.json");

check(typeof manifest.id === "string" && ID_PATTERN.test(manifest.id) && !manifest.id.includes(".."), "plugin.json: invalid id");
check(manifest.id === "ai-assistant", "plugin.json: id must be ai-assistant");
check(typeof manifest.name === "string" && manifest.name.trim().length > 0, "plugin.json: missing name");
check(typeof manifest.version === "string" && /^\d+\.\d+\.\d+$/.test(manifest.version), "plugin.json: version must be x.y.z");
check(manifest.version === pkg.version, "package.json version must match plugin.json version");
check(manifest.apiVersion === 1, "plugin.json: apiVersion must be 1");
check(manifest.author === "eDEX-Nova", "plugin.json: unexpected author");
check(typeof manifest.description === "string" && manifest.description.trim().length > 0, "plugin.json: missing description");

check(Array.isArray(manifest.permissions), "plugin.json: permissions must be an array");
if (Array.isArray(manifest.permissions)) {
    const unknown = manifest.permissions.filter(permission => !ALLOWED_PERMISSIONS.has(permission));
    check(unknown.length === 0, `plugin.json: unknown permissions: ${unknown.join(", ")}`);
    const expected = ["network", "secrets", "settings", "terminal:write", "systeminfo", "gpu"];
    for (const permission of expected) {
        check(manifest.permissions.includes(permission), `plugin.json: expected permission missing: ${permission}`);
    }
    check(!manifest.permissions.some(permission => permission.startsWith("fs:")), "plugin.json: filesystem permissions are not expected");
}

const mainPath = resolvePluginFile(manifest.main, "main");
if (mainPath) {
    try {
        execFileSync(process.execPath, ["--check", mainPath], { stdio: "pipe" });
        checks += 1;
    } catch (error) {
        errors.push(`main: syntax check failed: ${String(error.stderr || error.message).trim()}`);
    }
    const source = fs.readFileSync(mainPath, "utf8");
    check(source.includes("registerEdexPlugin("), "main: registerEdexPlugin call not found");
    check(!source.includes("\uFFFD"), "main: replacement characters found (encoding issue)");
}

check(Array.isArray(manifest.styles) && manifest.styles.length > 0, "plugin.json: styles must be a non-empty array");
if (Array.isArray(manifest.styles)) {
    for (const style of manifest.styles) {
        const stylePath = resolvePluginFile(style, "style");
        if (stylePath) {
            const css = fs.readFileSync(stylePath, "utf8");
            check(!css.includes("\uFFFD"), `${style}: replacement characters found (encoding issue)`);
        }
    }
}

check(fs.existsSync(path.join(root, "LICENSE")), "LICENSE is missing");
check(fs.existsSync(path.join(root, "README.md")), "README.md is missing");
check(!fs.readFileSync(path.join(root, "plugin.json"), "utf8").includes("\uFFFD"), "plugin.json: replacement characters found (encoding issue)");

if (errors.length > 0) {
    console.error(`FAILED (${errors.length} error${errors.length === 1 ? "" : "s"}, ${checks} checks)`);
    for (const error of errors) console.error(`- ${error}`);
    process.exit(1);
}

console.log(`OK ai-assistant ${manifest.version}: ${checks} checks passed`);
