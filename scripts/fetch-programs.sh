#!/usr/bin/env bash
# Dumps the two third-party programs the LiteSVM tests run against, straight
# from devnet: the pm-AMM program and Metaplex Token Metadata (which the
# pm-AMM calls when it creates a market). The binaries are not committed.
set -euo pipefail
cd "$(dirname "$0")/.."
URL="${SOLANA_URL:-https://api.devnet.solana.com}"
mkdir -p tests/fixtures
solana program dump -u "$URL" GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y tests/fixtures/pm_amm.so
solana program dump -u "$URL" metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s tests/fixtures/mpl_token_metadata.so
ls -l tests/fixtures/*.so
