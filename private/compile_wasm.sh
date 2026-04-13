#!/bin/bash
set -e # Stop script immediately on error

# Define paths (Updated to your specific location)
LIBOQS_INCLUDE_DIR="/home/lohithkadiyala/liboqs-wasm-mlkem512/include"
LIBOQS_LIB_DIR="/home/lohithkadiyala/liboqs-wasm-mlkem512/lib"

# --- Debug Checks ---
echo "[1/4] Checking file paths..."

if [ ! -f "kyber_bridge.c" ]; then
  echo "Error: 'kyber_bridge.c' not found in current directory."
  exit 1
fi

if [ ! -d "$LIBOQS_INCLUDE_DIR" ]; then
  echo "Error: Include directory not found at $LIBOQS_INCLUDE_DIR"
  exit 1
fi

if [ ! -d "$LIBOQS_LIB_DIR" ]; then
  echo "Error: Lib directory not found at $LIBOQS_LIB_DIR"
  exit 1
fi

echo "[2/4] Files found. Compiling..."

# Compile with Emscripten
# Added 'ccall' to EXPORTED_RUNTIME_METHODS
emcc kyber_bridge.c \
  -I "$LIBOQS_INCLUDE_DIR" \
  -L "$LIBOQS_LIB_DIR" \
  -l oqs \
  -o kyber.js \
  -O3 \
  -s WASM=1 \
  -s ALLOW_MEMORY_GROWTH=1 \
  -s EXPORTED_FUNCTIONS="['_init_kyber', '_generate_keypair', '_encapsulate_for', '_decapsulate', '_get_pk_ptr', '_get_sk_ptr', '_get_ct_ptr', '_get_ss_ptr', '_get_pk_len', '_get_sk_len', '_get_ct_len', '_get_ss_len', '_cleanup', '_set_secret_key', '_malloc', '_free']" \
  -s EXPORTED_RUNTIME_METHODS="['cwrap', 'ccall', 'getValue', 'HEAPU8']"

echo "[3/4] Compilation successful."
echo "[4/4] Check for kyber.js and kyber.wasm"
