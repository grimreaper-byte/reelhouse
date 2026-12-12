// The app tunnel's Turbo Module (src/turbo-modules/RhTunnel.ts): a thin wrapper over the Go library (tunnel/vega,
// linked in as librhtunnel.a). generated/ is made from the TypeScript spec by Amazon's codegen.
#pragma once
#include "generated/RhTunnelSpec.h"

namespace RhTunnelTurboModule {

// Calls that can wait on the network (start, setEndpoint: a name is looked up; discover) answer a Promise from a thread of
// their own, as Amazon asks; the rest answer straight away.
class RhTunnel : public RhTunnelSpec {
 public:
  RhTunnel();
  ~RhTunnel() noexcept;

  std::string generateKeyPair() override;
  std::string publicKeyOf(std::string privateKey) override;
  com::amazon::kepler::turbomodule::Promise start(std::string configJson) override;
  com::amazon::kepler::turbomodule::Promise setEndpoint(std::string endpoint) override;
  std::string rebind() override;
  std::string status() override;
  void stop() override;
  void stopAfter(double ms) override;
  com::amazon::kepler::turbomodule::Promise discover(double waitMs) override;
  std::string handoffStart(std::string name) override;
  std::string handoffTake() override;
  void handoffStop() override;
};

}  // namespace RhTunnelTurboModule
