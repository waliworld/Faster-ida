# Store coexistence tests

Use a temporary copy of the Go updater from
[mgu-store 0.8.83](https://github.com/robertnisipeanu/mgu-store/tree/877171f0fbd26b4e9524eb4e6dcddc94d42b761c/native/mgu-updater/go)
with Go 1.26 and its dependencies cached. Set STORE_GO to that source
directory. Run in the root of Faster-ida.

```sh
set -e
export FASTER_ROOT="$PWD"
node store-packages/check.js --catalog
work=$(mktemp -d)
cp -R "$STORE_GO/." "$work/"
cp store-packages/tests/faster_test.go.txt "$work/faster_test.go"
cp store-packages/tests/transfer_test.go.txt "$work/transfer_test.go"
(cd "$work" && GOPROXY=off go test -count=1 -v -run '^TestFaster' .)
```

The tests read the release catalogs and packaged app, exercise nine source
combinations, build a second app with the Store's own renamer and packer,
and check four transfer cases against temporary installed files. They model
the resulting inventory after a successful install and test both dependency
names. They do not deploy a service or contact a car or licensing server.
