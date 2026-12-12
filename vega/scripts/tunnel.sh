#!/bin/sh
# Runs on the build box (scripts/box.sh sends it with the tunnel's source): builds the Go app tunnel (tunnel/vega) as
# a C archive for each Vega architecture, with the clang and sysroots from Amazon's Vega SDK, into out/<arch>/
# (librhtunnel.a and its header). The dependencies come vendored, so nothing is downloaded here.
#
#   tunnel.sh <folder with tunnel/>     Go from ~/go-sdk/go (go.dev's Linux tarball; no sudo needed)
set -eu
root=${1:?the folder that holds tunnel/}
sdk=$(ls -d ~/vega/sdk/vega-sdk/main/*/packages | tail -1)
bin=$(ls -d "$sdk"/VodkaClangLinux/*/AL2_x86_64/DEV.STD.PTHREAD/build/linux/bin | tail -1)
go=${GO:-$HOME/go-sdk/go/bin/go}
[ -x "$go" ] || { echo "No Go at $go: unpack go.dev's go<version>.linux-amd64.tar.gz into ~/go-sdk"; exit 1; }
export GOTOOLCHAIN=local GOFLAGS=-mod=vendor GOPROXY=off CGO_ENABLED=1 GOOS=linux
cd "$root/tunnel/vega"
one() { # arch GOARCH clang-target sysroot-package
  sysroot=$(ls -d "$sdk/$4"/*/AL2_x86_64/DEV.STD.PTHREAD/build/sysroot-* | tail -1)
  out="$root/out/$1"
  mkdir -p "$out"
  GOARCH=$2 GOARM=7 CC="$bin/clang --target=$3 --sysroot=$sysroot" AR="$bin/llvm-ar" CGO_CFLAGS="-O2 -fPIC" \
    "$go" build -trimpath -buildmode=c-archive -ldflags="-s -w" -o "$out/librhtunnel.a" .
  echo "$1: $(du -h "$out/librhtunnel.a" | cut -f1)"
}
one armv7 arm arm-linux-gnueabihf VodkaSysrootArmv7
one aarch64 arm64 aarch64-linux-gnu VodkaSysrootAarch64
one x86_64 amd64 x86_64-unknown-linux-gnu VodkaSysrootX86_64
