# NetView engine as a container next to the bundled Ollama (compose profile "netview", see engine/README.md).
#   BACKEND=cpu (default) · cuda (NVIDIA, compose.gpu.yml) · vulkan (AMD/Intel graphics on Linux via /dev/dri)
ARG BACKEND=cpu
ARG BUILD_IMAGE=ubuntu:24.04
ARG RUN_IMAGE=ubuntu:24.04

FROM ${BUILD_IMAGE} AS build
ARG BACKEND
RUN apt-get update -q && DEBIAN_FRONTEND=noninteractive apt-get install -y -q --no-install-recommends \
      git cmake g++ make python3 ca-certificates libssl-dev \
      $( [ "$BACKEND" = vulkan ] && echo "glslc libvulkan-dev" ) \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /engine
COPY install.py netview-engine.cpp CMakeLists.txt LLAMA_VERSION ./
RUN python3 install.py --build --portable --backend "$BACKEND"

FROM ${RUN_IMAGE}
ARG BACKEND
RUN apt-get update -q && DEBIAN_FRONTEND=noninteractive apt-get install -y -q --no-install-recommends libgomp1 libssl3t64 \
      $( [ "$BACKEND" = vulkan ] && echo "libvulkan1 mesa-vulkan-drivers" ) \
 && rm -rf /var/lib/apt/lists/*
COPY --from=build /engine/bin /opt/netview
ENV LD_LIBRARY_PATH=/opt/netview
EXPOSE 11436
# shares the network of the Ollama container: Ollama is 127.0.0.1:11434, and the app finds the engine on Ollama's host
ENTRYPOINT ["/opt/netview/llama-netview-engine", "--host", "0.0.0.0", "--port", "11436"]
