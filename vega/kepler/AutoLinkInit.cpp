// Registers the app's own Turbo Module (the app tunnel) when Vega first loads libRhTunnel.so.
#include "turbo-modules/RhTunnel.h"

#include <Kepler/turbomodule/KeplerTurboModuleRegistration.h>

extern "C" {
__attribute__((visibility("default"))) void autoLinkKeplerTurboModulesV1() noexcept {
  KEPLER_REGISTER_TURBO_MODULE(RhTunnelTurboModule, RhTunnel);
}
}
