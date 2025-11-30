#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <oqs/oqs.h>

#define KEM_ALG_NAME OQS_KEM_alg_kyber_512

// Globals
OQS_KEM *kem_ctx = NULL;
uint8_t *my_public_key = NULL;
uint8_t *my_secret_key = NULL;

// Buffers
uint8_t *shared_secret_buffer = NULL;
uint8_t *ciphertext_buffer = NULL;

int init_kyber() {
    if (kem_ctx) return 1; 
    kem_ctx = OQS_KEM_new(KEM_ALG_NAME);
    if (!kem_ctx) return 0;

    my_public_key = malloc(kem_ctx->length_public_key);
    my_secret_key = malloc(kem_ctx->length_secret_key);
    shared_secret_buffer = malloc(kem_ctx->length_shared_secret);
    ciphertext_buffer = malloc(kem_ctx->length_ciphertext);

    return (my_public_key && my_secret_key && shared_secret_buffer && ciphertext_buffer) ? 1 : 0;
}

int generate_keypair() {
    if (!kem_ctx) return 0;
    return OQS_KEM_keypair(kem_ctx, my_public_key, my_secret_key) == OQS_SUCCESS;
}

// 🌟 NEW: Encapsulate using a specific Public Key (e.g. Bob's or My own for history)
int encapsulate_for(uint8_t *target_pk_bytes) {
    if (!kem_ctx) return 0;
    return OQS_KEM_encaps(kem_ctx, ciphertext_buffer, shared_secret_buffer, target_pk_bytes) == OQS_SUCCESS;
}

int decapsulate(uint8_t *input_ciphertext) {
    if (!kem_ctx) return 0;
    return OQS_KEM_decaps(kem_ctx, shared_secret_buffer, input_ciphertext, my_secret_key) == OQS_SUCCESS;
}

// Exporters
uint8_t* get_pk_ptr() { return my_public_key; }
uint8_t* get_sk_ptr() { return my_secret_key; }
uint8_t* get_ss_ptr() { return shared_secret_buffer; }
uint8_t* get_ct_ptr() { return ciphertext_buffer; }

int get_pk_len() { return kem_ctx ? kem_ctx->length_public_key : 0; }
int get_sk_len() { return kem_ctx ? kem_ctx->length_secret_key : 0; }
int get_ss_len() { return kem_ctx ? kem_ctx->length_shared_secret : 0; }
int get_ct_len() { return kem_ctx ? kem_ctx->length_ciphertext : 0; }

// 🌟 NEW: Restore Private Key (for login on new device)
void set_secret_key(uint8_t *sk_bytes) {
    if (kem_ctx && my_secret_key) {
        memcpy(my_secret_key, sk_bytes, kem_ctx->length_secret_key);
    }
}

void cleanup() {
    if (kem_ctx) {
        OQS_KEM_free(kem_ctx);
        free(my_public_key); free(my_secret_key);
        free(shared_secret_buffer); free(ciphertext_buffer);
        kem_ctx = NULL;
    }
}
