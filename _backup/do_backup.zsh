#!/bin/zsh

setopt ERR_EXIT NO_UNSET PIPE_FAIL

app_name='attainMesh'
script_name="${0:t}"
script_dir="${0:A:h}"
project_root="${script_dir:h}"
project_parent="${project_root:h}"
project_name="${project_root:t}"

usage() {
  print -u2 "Usage: $script_name <cDate> <message>"
  print -u2 "Example: $script_name 2026-06-28 before-sidebar-rework"
}

if (( $# < 2 )); then
  usage
  exit 1
fi

backup_cdate="$1"
backup_msg="${(j:-:)argv[2,-1]}"

# Keep the archive name safe even when the message contains spaces or slashes.
safe_cdate="${backup_cdate//[^A-Za-z0-9._-]/-}"
safe_msg="${backup_msg//[^A-Za-z0-9._-]/-}"

if [[ -z "$safe_cdate" || -z "$safe_msg" ]]; then
  print -u2 "Error: date and message must contain at least one filename-safe character."
  exit 1
fi

archive_name="${app_name}-${safe_cdate}-${safe_msg}-full.tar.bz2"
archive_path="${script_dir}/${archive_name}"
partial_path="${archive_path}.partial.$$"

if [[ -e "$archive_path" ]]; then
  print -u2 "Error: backup already exists: $archive_path"
  exit 1
fi

# Patterns are relative to project_parent because the archived entry is the
# project directory itself. Keep source, configuration, lockfiles, docs, and
# text fixture metadata; omit reproducible/heavy/generated content.
exclude_patterns=(
  # Git and other version-control metadata, including nested repositories.
  '*/.git'
  '*/.git/*'
  '*/.hg'
  '*/.hg/*'
  '*/.svn'
  '*/.svn/*'

  # This archive, previous archives, and interrupted backup files.
  "${project_name}/_backup/*.tar*"
  "${project_name}/_backups/*.tar*"

  # Dependency/library trees.
  '*/node_modules'
  '*/node_modules/*'

  # Build products and runtime output (Bun's `bun run build` writes to `dist/<target>`,
  # per scripts/build.ts).
  '*/build'
  '*/build/*'
  '*/dist'
  '*/dist/*'
  '*/out'
  '*/out/*'
  "${project_name}/data"
  "${project_name}/data/*"
  "${project_name}/output"
  "${project_name}/output/*"
  "${project_name}/outputs"
  "${project_name}/outputs/*"
  "${project_name}/tmp"
  "${project_name}/tmp/*"
  "${project_name}/temp"
  "${project_name}/temp/*"

  # CodeGraph's local index/daemon (.codegraph/): a regenerable sqlite index plus a
  # daemon log/pid/socket, not source.
  '*/.codegraph'
  '*/.codegraph/*'

  # Wrangler's generated local state and deployment-specific configuration.
  '*/.wrangler'
  '*/.wrangler/*'
  '*/wrangler.toml'
  '*/wrangler.sandbox.toml'
  '*/wrangler.production.toml'
  '*/wrangler.cloud_sand.toml'
  '*/wrangler.legacy-*.toml'

  # Bun/TypeScript build and test caches.
  '*/.cache'
  '*/.cache/*'
  '*.tsbuildinfo'
  '*/coverage'
  '*/coverage/*'
  '*.lcov'
  '*/.eslintcache'
  '*/logs'
  '*/logs/*'
  '*.log'

  # Existing compressed packages and archives.
  '*.zip'
  '*.7z'
  '*.rar'
  '*.tar'
  '*.tar.gz'
  '*.tgz'
  '*.tar.bz2'
  '*.tbz2'
  '*.tar.xz'
  '*.txz'

  # Local secrets, editor state, and operating-system metadata.
  '*/.env'
  '*/.env.*'
  '*/.dev.vars'
  '*/korosta_signing*'
  '*/.DS_Store'
  '*/.idea'
  '*/.idea/*'
  '*/.vscode'
  '*/.vscode/*'
  '*~'
  '*.swp'
  '*.swo'
)

exclude_args=()
for pattern in "${exclude_patterns[@]}"; do
  exclude_args+=("--exclude=$pattern")
done

cleanup_partial() {
  rm -f -- "$partial_path"
}
trap cleanup_partial EXIT INT TERM HUP

print "Creating full source backup:"
print "  $archive_path"

tar -cjvf "$partial_path" \
  "${exclude_args[@]}" \
  -C "$project_parent" \
  "$project_name"

mv -- "$partial_path" "$archive_path"
trap - EXIT INT TERM HUP

archive_size="$(du -h "$archive_path" | awk '{print $1}')"
print "Backup complete (${archive_size}): $archive_path"
