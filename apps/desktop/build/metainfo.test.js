// @vitest-environment node
import { describe, it, expect } from "vitest"
import { readFileSync, existsSync } from "node:fs"
import { join, resolve } from "node:path"
import { spawnSync } from "node:child_process"

const root = join(import.meta.dirname, "..")
const file = join(root, "assets", "linux", "com.knownexus.nexusmd.metainfo.xml")
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"))
const xml = existsSync(file) ? readFileSync(file, "utf8") : ""
const hasAppstreamcli = spawnSync("appstreamcli", ["--version"]).status === 0

// GNOME Software lists an installed RPM (with an Uninstall button) only when it ships AppStream metainfo.
describe("the AppStream metainfo", () => {
  it("describes the app for GNOME Software", () => {
    for (const s of [
      "<component type=\"desktop-application\">",
      "<id>com.knownexus.nexusmd</id>",
      "<launchable type=\"desktop-id\">nexusmd.desktop</launchable>",
      "<metadata_license>",
      "<project_license>MIT</project_license>",
      "<name>NexusMD</name>",
      "<summary>",
      "<description>",
    ]) expect(xml).toContain(s)
  })

  it("is installed into /usr/share/metainfo by the rpm", () => {
    const dest = "=/usr/share/metainfo/com.knownexus.nexusmd.metainfo.xml"
    const entry = (pkg.build.rpm?.fpm ?? []).find(a => a.endsWith(dest))
    expect(entry).toBeTruthy()
    expect(resolve(root, entry.slice(0, -dest.length))).toBe(file)
  })

  // An rpm block without its own artifactName makes electron-builder name the file after the npm
  // package (@nexusmd/desktop-…), in a folder that does not exist, and the build fails.
  it("keeps the rpm file named NexusMD-<version>.<arch>.rpm", () => {
    expect(pkg.build.rpm.artifactName).toBe("${productName}-${version}.${arch}.${ext}")
  })

  it.skipIf(!hasAppstreamcli)("passes appstreamcli validate", () => {
    const r = spawnSync("appstreamcli", ["validate", "--no-net", file], { encoding: "utf8" })
    expect(r.stdout + r.stderr).not.toMatch(/E:|error/i)
    expect(r.status).toBe(0)
  })
})
