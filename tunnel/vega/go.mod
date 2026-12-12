// The Vega OS app's tunnel library: the Android app's tunnel (../mobile) as a C archive, linked into the Vega app's
// Turbo Module (vega/kepler/). A module of its own, like mobile/, so neither one's needs apply to the other.
module reelhouse/tunnel/vega

go 1.26.0

require (
	reelhouse/tunnel/mobile v0.0.0
	rsc.io/qr v0.2.0
)

require (
	github.com/google/btree v1.1.2 // indirect
	golang.org/x/crypto v0.58.0 // indirect
	golang.org/x/mobile v0.0.0-20261011034528-197770444867 // indirect
	golang.org/x/mod v0.42.0 // indirect
	golang.org/x/net v0.61.0 // indirect
	golang.org/x/sync v0.24.0 // indirect
	golang.org/x/sys v0.49.0 // indirect
	golang.org/x/time v0.7.0 // indirect
	golang.org/x/tools v0.52.0 // indirect
	golang.zx2c4.com/wintun v0.0.0-20230126152724-0fa3db229ce2 // indirect
	golang.zx2c4.com/wireguard v0.0.0-20261006164505-2631ce99a06f // indirect
	gvisor.dev/gvisor v0.0.0-20250503011706-39ed1f5ac29c // indirect
	reelhouse/tunnel v0.0.0 // indirect
)

replace (
	reelhouse/tunnel => ../
	reelhouse/tunnel/mobile => ../mobile
)
