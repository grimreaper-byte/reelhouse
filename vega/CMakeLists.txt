# The app's native part: the app tunnel's Turbo Module (kepler/), built by `npm run build:app` (vega build) for each
# architecture. The Go library it wraps (tunnel/vega) is built first by scripts/box.sh into kepler/prebuilt/<arch>/
# (not in git); see vega/README.md, "The app tunnel".
cmake_minimum_required(VERSION 3.15)
project(RhTunnel VERSION 1.0 LANGUAGES CXX C)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
set(CMAKE_POSITION_INDEPENDENT_CODE ON)
set(CMAKE_EXPORT_COMPILE_COMMANDS ON)
# Every symbol must be found when linking, not when Vega loads the library.
add_link_options("LINKER:--no-undefined" "LINKER:-z,defs")

# Vega's toolchains name the processors armv7 (the sticks), aarch64 and x86_64 (the emulator).
if(CMAKE_SYSTEM_PROCESSOR MATCHES "^(arm|armv7)")
  set(RH_ARCH armv7)
elseif(CMAKE_SYSTEM_PROCESSOR MATCHES "^(aarch64|arm64)")
  set(RH_ARCH aarch64)
else()
  set(RH_ARCH x86_64)
endif()
set(RH_GO ${CMAKE_CURRENT_SOURCE_DIR}/kepler/prebuilt/${RH_ARCH})
if(NOT EXISTS ${RH_GO}/librhtunnel.a)
  message(FATAL_ERROR "No ${RH_GO}/librhtunnel.a: build the Go tunnel first (scripts/box.sh tunnel)")
endif()

find_package(turbomoduleAPI CONFIG REQUIRED)
kepler_add_turbo_module_library(RhTunnel
  kepler/turbo-modules/generated/RhTunnelSpec.cpp
  kepler/turbo-modules/RhTunnel.cpp
  kepler/AutoLinkInit.cpp)
target_include_directories(RhTunnel PRIVATE ${RH_GO})
target_link_libraries(RhTunnel PRIVATE ${RH_GO}/librhtunnel.a pthread)
install(TARGETS RhTunnel)
