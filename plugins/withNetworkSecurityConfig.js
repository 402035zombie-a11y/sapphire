// plugins/withNetworkSecurityConfig.js
// Expo ships no network-security-config template, and a stale res/xml/
// network_security_config.xml in the generated android/ project makes
// `lintVitalRelease` fail with "No <domain> elements in <domain-config>"
// (a domain-config must contain at least one <domain>).
//
// Two things happen on every prebuild:
//  1. Write a valid config: base-config blocks cleartext (all app traffic is
//     HTTPS), with one domain-config for real loopback domains so the Metro
//     dev server still works in debug builds.
//  2. Pin the Gradle daemon heap/metaspace so lint never runs on the 256 MB
//     default metaspace (it OOMs on the larger app/lint model).
const fs = require("fs");
const path = require("path");
const { withDangerousMod, withGradleProperties } = require("expo/config-plugins");

const XML = `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
    <base-config cleartextTrafficPermitted="false" />
    <domain-config cleartextTrafficPermitted="true">
        <domain includeSubdomains="true">localhost</domain>
        <domain includeSubdomains="true">10.0.2.2</domain>
    </domain-config>
</network-security-config>
`;

const RES_XML_DIR = path.join(__dirname, "..", "android", "app", "src", "main", "res", "xml");
const JVMARGS = "-Xmx2048m -XX:MaxMetaspaceSize=512m";

module.exports = function withNetworkSecurityConfig(config) {
  config = withDangerousMod(config, ["android", async (cfg) => {
    fs.mkdirSync(RES_XML_DIR, { recursive: true });
    fs.writeFileSync(path.join(RES_XML_DIR, "network_security_config.xml"), XML);
    return cfg;
  }]);

  config = withGradleProperties(config, (ctx) => {
    const props = ctx.modResults ?? [];
    const withoutJvmargs = props.filter((p) => !(p.type === "property" && p.key === "org.gradle.jvmargs"));
    withoutJvmargs.push({ type: "property", key: "org.gradle.jvmargs", value: JVMARGS });
    return { ...ctx, modResults: withoutJvmargs };
  });

  return config;
};