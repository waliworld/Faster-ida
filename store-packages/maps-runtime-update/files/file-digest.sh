# SPDX-License-Identifier: GPL-3.0-or-later
# Some unit images have a smaller shell toolbox. Maps already uses Node 8.
file_digest() {
    [ -r "$1" ] || return 1
    if sum=$(sha256sum "$1" 2>/dev/null); then
        printf '%s\n' "${sum%% *}"
    else
        node -e 'var fs=require("fs"), h=require("crypto").createHash("sha256"); process.stdout.write(h.update(fs.readFileSync(process.argv[1])).digest("hex"));' "$1" 2>/dev/null
    fi
}
