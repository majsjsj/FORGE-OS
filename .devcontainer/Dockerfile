FROM mcr.microsoft.com/devcontainers/python:1-3.11-bookworm

ARG FLUTTER_VERSION=3.50.1
ENV FLUTTER_HOME=/opt/flutter
ENV PATH=${FLUTTER_HOME}/bin:${PATH}

RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential curl unzip zip git jq xvfb libgl1 libxi6 libxrender1 libxrandr2 libxcursor1 libxinerama1 \
    xz-utils libstdc++6 libglu1-mesa ca-certificates openjdk-17-jdk clang cmake ninja-build pkg-config libgtk-3-dev liblzma-dev \
    && rm -rf /var/lib/apt/lists/*

RUN git clone --depth 1 --branch "${FLUTTER_VERSION}" https://github.com/flutter/flutter.git "${FLUTTER_HOME}" \
    && chown -R vscode:vscode "${FLUTTER_HOME}"

WORKDIR /workspaces/FORGE-OS
