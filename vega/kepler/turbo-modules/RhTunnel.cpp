#include "RhTunnel.h"

#include <thread>

#include "librhtunnel.h"  // made by go build -buildmode=c-archive (scripts/tunnel.sh)

using namespace com::amazon::kepler::turbomodule;

namespace RhTunnelTurboModule {

namespace {
// Copies a Go answer (JSON in memory Go allocated) and gives the memory back.
std::string take(char* answer) {
  if (!answer) return "{\"error\":\"no answer from the tunnel\"}";
  std::string s(answer);
  RhFree(answer);
  return s;
}

// Go takes char* but only reads it.
char* arg(const std::string& s) { return const_cast<char*>(s.c_str()); }
}  // namespace

RhTunnel::RhTunnel() {}
RhTunnel::~RhTunnel() noexcept {}

std::string RhTunnel::generateKeyPair() { return take(RhGenerateKeyPair()); }

std::string RhTunnel::publicKeyOf(std::string privateKey) { return take(RhPublicKeyOf(arg(privateKey))); }

Promise RhTunnel::start(std::string configJson) {
  return Promise([configJson](const std::shared_ptr<Promise>& promise) {
    std::thread([configJson, promise]() { promise->resolve(take(RhStart(arg(configJson)))); }).detach();
  });
}

Promise RhTunnel::setEndpoint(std::string endpoint) {
  return Promise([endpoint](const std::shared_ptr<Promise>& promise) {
    std::thread([endpoint, promise]() { promise->resolve(take(RhSetEndpoint(arg(endpoint)))); }).detach();
  });
}

std::string RhTunnel::rebind() { return take(RhRebind()); }

std::string RhTunnel::status() { return take(RhStatus()); }

void RhTunnel::stop() { RhStop(); }

void RhTunnel::stopAfter(double ms) { RhStopAfter(static_cast<long long>(ms)); }

Promise RhTunnel::discover(double waitMs) {
  const long long wait = static_cast<long long>(waitMs);
  return Promise([wait](const std::shared_ptr<Promise>& promise) {
    std::thread([wait, promise]() { promise->resolve(take(RhDiscover(wait))); }).detach();
  });
}

std::string RhTunnel::handoffStart(std::string name) { return take(RhHandoffStart(arg(name))); }

std::string RhTunnel::handoffTake() { return take(RhHandoffTake()); }

void RhTunnel::handoffStop() { RhHandoffStop(); }

}  // namespace RhTunnelTurboModule
