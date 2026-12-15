//! Configuration that can be supplied to the `api` module when using Pagefind as a service.

use anyhow::{bail, Result};
use clap::Parser;
use rust_patch::Patch;
use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, env, path::PathBuf, str::FromStr};
use twelf::config;
use typed_builder::TypedBuilder;

use crate::{
    logging::{LogLevel, Logger},
    utils::WORD_SYMBOLS,
};

//
// If editing this configuration struct,
// also make sure to edit the patch config below,
// (if it makes sense for that option to be set via the service),
// and also update any wrapper packages to include definitions for that option.
//
// No options should be added that are required.
//

#[config]
#[derive(Parser, Debug, Clone)]
#[clap(author, version, about, long_about = None)]
pub(crate) struct PagefindInboundConfig {
    #[clap(long, help = "DEPRECATED: Use the `site` option instead")]
    #[clap(required = false, hide = true)]
    #[serde(default)] // This is actually required, but we validate that later
    pub(crate) source: String,

    #[clap(long, short, help = "The location of your built static website")]
    #[clap(required = false)]
    #[serde(default)] // This is actually required, but we validate that later
    pub(crate) site: String,

    #[clap(
        long,
        short,
        help = "DEPRECATED: Use `output_subdir` or `output_path` instead"
    )]
    #[clap(required = false, hide = true)]
    pub(crate) bundle_dir: Option<String>,

    #[clap(
        long,
        help = "Where to output the search bundle, relative to the processed site"
    )]
    #[clap(required = false)]
    pub(crate) output_subdir: Option<String>,

    #[clap(
        long,
        help = "Where to output the search bundle, relative to the working directory of the command"
    )]
    #[clap(required = false)]
    pub(crate) output_path: Option<String>,

    #[clap(
        long,
        help = "The element Pagefind should treat as the root of the document. Usually you will want to use the data-pagefind-body attribute instead."
    )]
    #[clap(required = false)]
    #[serde(default = "defaults::default_root_selector")]
    pub(crate) root_selector: String,

    #[clap(
        long,
        help = "Custom selectors that Pagefind should ignore when indexing. Usually you will want to use the data-pagefind-ignore attribute instead."
    )]
    #[clap(required = false)]
    #[serde(default)]
    pub(crate) exclude_selectors: Vec<String>,

    #[clap(
        long,
        help = "The file glob Pagefind uses to find HTML files. Defaults to \"**/*.{html}\""
    )]
    #[clap(required = false)]
    #[serde(default = "defaults::default_glob")]
    pub(crate) glob: String,

    #[clap(
        long,
        help = "Ignore any detected languages and index the whole site as a single language. Expects an ISO 639-1 code."
    )]
    #[clap(required = false)]
    pub(crate) force_language: Option<String>,

    #[clap(
        long,
        help = "Include these characters when indexing and searching words. Useful for sites documenting technical topics such as programming languages."
    )]
    #[clap(required = false)]
    pub(crate) include_characters: Option<String>,

    #[clap(
        long,
        value_parser = SubstringAliases::from_str,
        help = "Canonical search forms as a JSON object, e.g. '{\"ł\":\"l\",\"æ\":\"ae\"}'. Sources must be single lowercase characters."
    )]
    #[clap(required = false)]
    #[serde(default)]
    pub(crate) substring_aliases: Option<SubstringAliases>,

    #[clap(
        long,
        help = "Serve the source directory after creating the search index"
    )]
    #[clap(required = false)]
    #[serde(default = "defaults::default_false")]
    pub(crate) serve: bool,

    #[clap(
        long,
        short,
        help = "Print verbose logging while indexing the site. Does not impact the web-facing search."
    )]
    #[clap(required = false)]
    #[serde(default = "defaults::default_false")]
    pub(crate) verbose: bool,

    #[clap(
        long,
        short,
        help = "Only log errors and warnings while indexing the site. Does not impact the web-facing search."
    )]
    #[clap(required = false)]
    #[serde(default = "defaults::default_false")]
    pub(crate) quiet: bool,

    #[clap(
        long,
        help = "Only log errors while indexing the site. Does not impact the web-facing search."
    )]
    #[clap(required = false)]
    #[serde(default = "defaults::default_false")]
    pub(crate) silent: bool,

    #[clap(
        long,
        short,
        help = "Path to a logfile to write to. Will replace the file on each run"
    )]
    #[clap(required = false)]
    #[serde(default)]
    pub(crate) logfile: Option<String>,

    #[clap(
        long,
        short,
        help = "Keep \"index.html\" at the end of search result paths. Defaults to false, stripping \"index.html\"."
    )]
    #[clap(required = false)]
    #[serde(default = "defaults::default_false")]
    pub(crate) keep_index_url: bool,

    #[clap(
        long,
        help = "Output the Pagefind Playground to <bundle_dir>/playground/ when building the search index. By default, this is only available via --serve."
    )]
    #[clap(required = false)]
    #[serde(default = "defaults::default_false")]
    pub(crate) write_playground: bool,

    #[clap(
        long,
        help = "The maximum number of fragment files to output per language. If a language contains more pages than this, its fragments will be bundled into shared files."
    )]
    #[clap(required = false)]
    pub(crate) max_fragments: Option<u32>,

    #[clap(long)]
    #[clap(required = false, hide = true)]
    #[serde(default = "defaults::default_false")]
    pub(crate) service: bool,
}

#[derive(Debug, Deserialize, Serialize, Patch, TypedBuilder)]
#[patch = "PagefindInboundConfig"]
#[builder(
    doc,
    field_defaults(default, setter(strip_option)),
    builder_method(
        vis = "pub",
        doc = "Create a builder for building `PagefindServiceConfig` for the api."
    ),
    builder_type(vis = "pub"),
    build_method(vis = "pub")
)]
/// Fields that can be set via the Pagefind service.
/// In other words, the subset of the Pagefind configuration that makes sense to set globally,
/// excluding fields that are irrelevant or set when each individual method is called.
///
/// Must be constructed through the `PagefindServiceConfigBuilder` interface.
pub struct PagefindServiceConfig {
    /// The element Pagefind should treat as the root of the document.
    pub(crate) root_selector: Option<String>,
    /// Custom selectors that Pagefind should ignore when indexing.
    pub(crate) exclude_selectors: Option<Vec<String>>,
    #[patch(as_option)]
    /// Ignore any detected languages and index the whole site as a single language. Expects an ISO 639-1 code.
    pub(crate) force_language: Option<String>,
    /// Print verbose logging while indexing the site. Does not impact the web-facing search.
    pub(crate) verbose: Option<bool>,
    #[patch(as_option)]
    /// Path to a logfile to write to. Will replace the file on each run
    pub(crate) logfile: Option<String>,
    /// Keep \"index.html\" at the end of search result paths. Defaults to false, stripping \"index.html\".
    pub(crate) keep_index_url: Option<bool>,
    /// Output the Pagefind Playground to <bundle_dir>/playground/ when building the search index.
    pub(crate) write_playground: Option<bool>,
    #[patch(as_option)]
    /// Include these characters when indexing and searching words.
    pub(crate) include_characters: Option<String>,
    #[patch(as_option)]
    /// Search equivalences from single lowercase characters to canonical strings.
    /// Applied after diacritic normalization. Defaults to an empty map.
    #[builder(setter(!strip_option, transform = |aliases: BTreeMap<String, String>| Some(SubstringAliases(aliases))))]
    pub(crate) substring_aliases: Option<SubstringAliases>,
    #[patch(as_option)]
    /// The maximum number of fragment files to output per language.
    pub(crate) max_fragments: Option<u32>,
}

#[derive(Debug, Clone, Default, Serialize)]
// TypedBuilder exposes field types in its generated public type state.
#[doc(hidden)]
pub struct SubstringAliases(pub(crate) BTreeMap<String, String>);

impl<'de> Deserialize<'de> for SubstringAliases {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: serde::Deserializer<'de>,
    {
        struct AliasVisitor;
        impl<'de> serde::de::Visitor<'de> for AliasVisitor {
            type Value = SubstringAliases;

            fn expecting(&self, formatter: &mut std::fmt::Formatter) -> std::fmt::Result {
                formatter.write_str("a JSON object or a JSON object string")
            }

            fn visit_map<A>(self, mut map: A) -> Result<Self::Value, A::Error>
            where
                A: serde::de::MapAccess<'de>,
            {
                let mut aliases = BTreeMap::new();
                while let Some((source, target)) = map.next_entry::<String, String>()? {
                    if aliases.contains_key(&source) {
                        return Err(serde::de::Error::custom(format!(
                            "Duplicate substring alias source {source:?}"
                        )));
                    }
                    aliases.insert(source, target);
                }
                Ok(SubstringAliases(aliases))
            }

            fn visit_str<E>(self, value: &str) -> Result<Self::Value, E>
            where
                E: serde::de::Error,
            {
                serde_json::from_str(value).map_err(E::custom)
            }

            fn visit_string<E>(self, value: String) -> Result<Self::Value, E>
            where
                E: serde::de::Error,
            {
                self.visit_str(&value)
            }
        }
        deserializer.deserialize_any(AliasVisitor)
    }
}

impl FromStr for SubstringAliases {
    type Err = String;

    fn from_str(value: &str) -> Result<Self, Self::Err> {
        serde_json::from_str(value).map_err(|error| error.to_string())
    }
}

mod defaults {
    pub fn default_bundle_dir() -> String {
        "pagefind".into()
    }
    pub fn default_root_selector() -> String {
        "html".into()
    }
    pub fn default_glob() -> String {
        "**/*.{html}".into()
    }
    pub fn default_false() -> bool {
        false
    }
    pub fn default_index_chunk_size() -> usize {
        20000
    }
}

// The configuration object used internally
#[derive(Debug, Clone)]
pub(crate) struct SearchOptions {
    pub(crate) working_directory: PathBuf,
    pub(crate) site_source: PathBuf,
    pub(crate) bundle_output: PathBuf,
    pub(crate) root_selector: String,
    pub(crate) exclude_selectors: Vec<String>,
    pub(crate) glob: String,
    pub(crate) force_language: Option<String>,
    pub(crate) include_characters: Vec<char>,
    pub(crate) substring_aliases: BTreeMap<String, String>,
    pub(crate) version: &'static str,
    pub(crate) logger: Logger,
    pub(crate) keep_index_url: bool,
    pub(crate) running_as_service: bool,
    pub(crate) write_playground: bool,
    pub(crate) config_warnings: ConfigWarnings,
    pub(crate) index_chunk_size: usize,
    pub(crate) max_fragments: Option<u32>,
}

#[derive(Debug, Clone)]
pub(crate) struct ConfigWarnings {
    pub(crate) unconfigured_bundle_output: bool,
    pub(crate) using_deprecated_source: bool,
    pub(crate) using_deprecated_bundle_dir: bool,
}

impl SearchOptions {
    pub(crate) fn load(config: PagefindInboundConfig) -> Result<Self> {
        if !config.service && config.site.is_empty() && config.source.is_empty() {
            eprintln!("Required argument site not supplied. Pagefind needs to know the root of your built static site.");
            eprintln!("Provide a --site flag, a PAGEFIND_SITE environment variable, or a site key in a Pagefind configuration file.");
            bail!("Missing argument: site");
        } else {
            let log_level = if config.verbose {
                LogLevel::Verbose
            } else if config.quiet {
                LogLevel::Quiet
            } else if config.silent {
                LogLevel::Silent
            } else {
                LogLevel::Standard
            };

            let log_to_terminal = !config.service;
            let working_directory = env::current_dir().unwrap();

            let site_source = if !config.site.is_empty() {
                working_directory.join(PathBuf::from(config.site))
            } else {
                working_directory.join(PathBuf::from(config.source.clone()))
            };

            // For backwards compat pre-1.0, we output files for older defaults
            // when the path hasn't been set
            let configured_bundle_output = config
                .output_path
                .as_ref()
                .or(config.output_subdir.as_ref())
                .or(config.bundle_dir.as_ref())
                .is_some();

            let warnings = ConfigWarnings {
                unconfigured_bundle_output: !configured_bundle_output,
                using_deprecated_source: !config.source.is_empty(),
                using_deprecated_bundle_dir: config.bundle_dir.is_some(),
            };

            let bundle_output = if let Some(subdir) = config.output_path {
                working_directory.join(subdir)
            } else {
                let subdir = config
                    .output_subdir
                    .or(config.bundle_dir)
                    .unwrap_or_else(|| defaults::default_bundle_dir());
                site_source.join(subdir)
            };

            let mut include_characters = WORD_SYMBOLS.to_vec();
            if let Some(custom_include_characters) = config.include_characters {
                include_characters.extend(custom_include_characters.chars());
            }

            let substring_aliases = validate_aliases(
                config.substring_aliases.unwrap_or_default().0,
                &include_characters,
            )?;

            Ok(Self {
                working_directory,
                site_source,
                bundle_output,
                root_selector: config.root_selector,
                exclude_selectors: config.exclude_selectors,
                glob: config.glob,
                force_language: config.force_language,
                include_characters,
                substring_aliases,
                version: env!("CARGO_PKG_VERSION"),
                logger: Logger::new(
                    log_level,
                    log_to_terminal,
                    config.logfile.map(PathBuf::from),
                ),
                keep_index_url: config.keep_index_url,
                running_as_service: config.service,
                write_playground: config.write_playground,
                config_warnings: warnings,
                index_chunk_size: env::var("PAGEFIND_UNSTABLE_INDEX_CHUNK_SIZE")
                    .ok()
                    .and_then(|s| s.parse().ok())
                    .unwrap_or(defaults::default_index_chunk_size()),
                max_fragments: config.max_fragments,
            })
        }
    }
}

fn validate_aliases(
    aliases: BTreeMap<String, String>,
    include_characters: &[char],
) -> Result<BTreeMap<String, String>> {
    for (source, target) in &aliases {
        if source.chars().count() != 1 {
            bail!(
                "Invalid substring alias source {:?}: it must contain exactly one Unicode scalar",
                source
            );
        }
        if target.is_empty() {
            bail!(
                "Invalid substring alias {:?}: target must be non-empty",
                source
            );
        }
        if source.chars().any(char::is_whitespace) || target.chars().any(char::is_whitespace) {
            bail!(
                "Invalid substring alias {:?}: source and target must not contain whitespace",
                source
            );
        }
        if source != &source.to_lowercase() || target != &target.to_lowercase() {
            bail!(
                "Invalid substring alias {:?}: source and target must be lowercase",
                source
            );
        }
        if source.chars().any(|character| {
            !character.is_alphanumeric() && !include_characters.contains(&character)
        }) {
            bail!("Invalid substring alias {:?}: source contains a character excluded by tokenizer rules", source);
        }
        if crate::fossick::normalize_diacritics(source).is_some()
            || crate::fossick::normalize_diacritics(target).is_some()
        {
            bail!("Invalid substring alias {:?}: source and target must be stable under diacritic normalization", source);
        }
        if source == target {
            bail!(
                "Invalid substring alias {:?}: identity mappings are not allowed",
                source
            );
        }
        if target.chars().any(|character| {
            !character.is_alphanumeric() && !include_characters.contains(&character)
        }) {
            bail!("Invalid substring alias {:?}: target contains a character excluded by tokenizer rules", source);
        }
    }
    for (source, target) in &aliases {
        if aliases
            .keys()
            .any(|configured_source| target.contains(configured_source))
        {
            bail!(
                "Invalid substring alias {:?}: target contains a configured source character",
                source
            );
        }
    }
    Ok(aliases)
}

impl ConfigWarnings {
    pub(crate) fn get_strings(&self) -> Vec<String> {
        let mut strings = vec![];
        if self.using_deprecated_bundle_dir {
            strings.push(
                "\n\
                 The `bundle-dir` option is deprecated as of Pagefind 1.0. \
                 Use either `output-subdir` or `output-path` instead:\n\n\
                 cli:    --output-subdir\n\
                 config: output_subdir\n\
                 env:    PAGEFIND_OUTPUT_SUBDIR\n\
                 └─ \"Where to output the search files, relative to the processed site\"\n\n\
                 cli:    --output-path\n\
                 config: output_path\n\
                 env:    PAGEFIND_OUTPUT_PATH\n\
                 └─ \"Where to output the search files, relative to the working directory of the command\"\n"
                    .into(),
            );
        }

        if self.using_deprecated_source {
            strings.push(
                "\n\
                 The `source` option is deprecated as of Pagefind 1.0. \
                 The `source` option has been renamed to `site`:\n\n\
                 cli:    --site\n\
                 config: site\n\
                 env:    PAGEFIND_SITE\n\
                 └─ \"The location of your built static website\"\n"
                    .into(),
            );
        }

        strings
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use clap::CommandFactory;
    use twelf::Layer;

    fn map(pairs: &[(&str, &str)]) -> BTreeMap<String, String> {
        pairs
            .iter()
            .map(|(source, target)| (source.to_string(), target.to_string()))
            .collect()
    }

    #[test]
    fn aliases_validate_canonical_sources_and_expandable_targets() {
        let aliases = map(&[("ł", "l"), ("æ", "ae"), ("ħ", "h"), ("ґ", "г")]);
        assert_eq!(validate_aliases(aliases.clone(), &[]).unwrap(), aliases);
        assert!(validate_aliases(BTreeMap::new(), &[]).is_ok());
        assert!(validate_aliases(map(&[("+", "plus")]), &['+']).is_ok());
        assert!(validate_aliases(map(&[("ł", "+")]), &['+']).is_ok());
    }

    #[test]
    fn invalid_aliases_fail_before_options_are_created() {
        for (source, target) in [
            ("", "l"),
            ("ch", "c"),
            ("ł", ""),
            (" ", "x"),
            ("ł", "a b"),
            ("Ł", "l"),
            ("ł", "L"),
            ("ą", "a"),
            ("ł", "á"),
            ("ł", "a\u{301}"),
            ("ł", "ł"),
            ("+", "plus"),
            ("ł", "+"),
            ("ł", "alł"),
        ] {
            let config: PagefindInboundConfig = serde_json::from_value(serde_json::json!({
                "service": true, "substring_aliases": {source: target}
            }))
            .unwrap();
            assert!(
                SearchOptions::load(config).is_err(),
                "accepted {source:?} -> {target:?}"
            );
        }
        assert!(validate_aliases(map(&[("ł", "l"), ("l", "x")]), &[]).is_err());
        assert!(validate_aliases(map(&[("ł", "l"), ("l", "ł")]), &[]).is_err());
    }

    #[test]
    fn aliases_deserialize_objects_and_json_strings_and_reject_duplicates() {
        let json = r#"{"ł":"l","æ":"ae"}"#;
        let aliases: SubstringAliases = serde_json::from_str(json).unwrap();
        let string_aliases: SubstringAliases =
            serde_json::from_value(serde_json::json!(json)).unwrap();
        assert_eq!(aliases.0, string_aliases.0);
        assert_eq!(
            serde_json::to_string(&aliases).unwrap(),
            r#"{"æ":"ae","ł":"l"}"#
        );
        for json in [r#"{"ł":"l","ł":"x"}"#, r#"{"ł":5}"#, "[]", "null"] {
            assert!(SubstringAliases::from_str(json).is_err(), "accepted {json}");
        }
        let duplicate_string = serde_json::json!(r#"{"ł":"l","ł":"x"}"#);
        assert!(serde_json::from_value::<SubstringAliases>(duplicate_string).is_err());
    }

    #[test]
    fn cli_alias_map_replaces_the_lower_priority_map_including_with_empty_map() {
        for (json, expected) in [
            (r#"{"æ":"ae"}"#, map(&[("æ", "ae")])),
            ("{}", BTreeMap::new()),
        ] {
            let matches = PagefindInboundConfig::command()
                .try_get_matches_from(["pagefind", "--site", "public", "--substring-aliases", json])
                .unwrap();
            let lower = PagefindInboundConfig::command()
                .try_get_matches_from(["pagefind", "--substring-aliases", r#"{"ł":"l"}"#])
                .unwrap();
            let config =
                PagefindInboundConfig::with_layers(&[Layer::Clap(lower), Layer::Clap(matches)])
                    .unwrap();
            assert_eq!(
                SearchOptions::load(config).unwrap().substring_aliases,
                expected
            );
        }
    }

    #[test]
    fn service_builder_accepts_a_typed_string_map() {
        let aliases = map(&[("ł", "l")]);
        let config = PagefindServiceConfig::builder()
            .substring_aliases(aliases.clone())
            .build();
        assert_eq!(config.substring_aliases.unwrap().0, aliases);
    }

    #[test]
    fn structured_config_formats_accept_alias_maps() {
        for (extension, content) in [
            (
                "json",
                r#"{"site":"public","substring_aliases":{"ł":"l","æ":"ae"}}"#,
            ),
            (
                "yaml",
                "site: public\nsubstring_aliases:\n  ł: l\n  æ: ae\n",
            ),
            (
                "toml",
                "site = \"public\"\n[substring_aliases]\n\"ł\" = \"l\"\n\"æ\" = \"ae\"\n",
            ),
        ] {
            let path = env::temp_dir().join(format!(
                "pagefind-aliases-{}.{}",
                std::process::id(),
                extension
            ));
            std::fs::write(&path, content).unwrap();
            let layer = match extension {
                "json" => Layer::Json(path.clone()),
                "yaml" => Layer::Yaml(path.clone()),
                _ => Layer::Toml(path.clone()),
            };
            let config = PagefindInboundConfig::with_layers(&[layer]);
            std::fs::remove_file(path).unwrap();
            assert_eq!(
                SearchOptions::load(config.unwrap())
                    .unwrap()
                    .substring_aliases,
                map(&[("ł", "l"), ("æ", "ae")])
            );
        }
    }

    #[test]
    fn environment_accepts_json_alias_maps() {
        // A dedicated prefix avoids interacting with other tests' PAGEFIND_* variables.
        env::set_var("PAGEFIND_ALIAS_TEST_SITE", "public");
        env::set_var("PAGEFIND_ALIAS_TEST_SUBSTRING_ALIASES", r#"{"ł":"l"}"#);
        let config =
            PagefindInboundConfig::with_layers(&[Layer::Env(Some("PAGEFIND_ALIAS_TEST_".into()))]);
        env::remove_var("PAGEFIND_ALIAS_TEST_SITE");
        env::remove_var("PAGEFIND_ALIAS_TEST_SUBSTRING_ALIASES");
        assert_eq!(
            SearchOptions::load(config.unwrap())
                .unwrap()
                .substring_aliases,
            map(&[("ł", "l")])
        );
    }
}
