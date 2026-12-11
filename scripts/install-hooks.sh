#!/bin/sh
# Installs the pre-push hook that runs the fast repository check (`npm run check:fast`:
# everything except tests; CI runs the full `npm run check`).
set -eu
common_dir=$(git rev-parse --git-common-dir)
hook="$common_dir/hooks/pre-push"
mkdir -p "$common_dir/hooks"
cat > "$hook" <<'HOOK'
#!/bin/sh
root=$(git rev-parse --show-toplevel) || exit 1
cd "$root" && exec npm run check:fast
HOOK
chmod +x "$hook"
echo "Installed $hook"
