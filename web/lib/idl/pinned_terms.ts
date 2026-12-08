/**
 * Program IDL in camelCase format in order to be used in JS/TS.
 *
 * Note that this is only a type helper and is not the actual IDL. The original
 * IDL can be found at `target/idl/pinned_terms.json`.
 */
export type PinnedTerms = {
  "address": "DEjwdgtfrWfa513Jb7eh3eVEysmTZ5ZgqP5fuudNuSCB",
  "metadata": {
    "name": "pinnedTerms",
    "version": "0.1.0",
    "spec": "0.1.0",
    "description": "Pinned Terms: bonded pm-AMM markets whose holders can exit at a pinned price when the rules change"
  },
  "instructions": [
    {
      "name": "announceAmendment",
      "docs": [
        "F4: replace clause `clause_index` (or append one when it equals the",
        "clause count), freeze the pin and open the exit window."
      ],
      "discriminator": [
        76,
        202,
        195,
        175,
        250,
        61,
        159,
        252
      ],
      "accounts": [
        {
          "name": "creator",
          "writable": true,
          "signer": true,
          "relations": [
            "pinnedMarket"
          ]
        },
        {
          "name": "pinnedMarket",
          "writable": true
        },
        {
          "name": "prevRules",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  117,
                  108,
                  101,
                  115
                ]
              },
              {
                "kind": "account",
                "path": "pinnedMarket"
              },
              {
                "kind": "account",
                "path": "pinned_market.current_version",
                "account": "pinnedMarket"
              }
            ]
          }
        },
        {
          "name": "newRules",
          "writable": true
        },
        {
          "name": "pmMarket",
          "relations": [
            "pinnedMarket"
          ]
        },
        {
          "name": "bond"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "clauseIndex",
          "type": "u8"
        },
        {
          "name": "text",
          "type": "string"
        },
        {
          "name": "reason",
          "type": "string"
        }
      ]
    },
    {
      "name": "buy",
      "docs": [
        "F2: buy YES (side 0) or NO (side 1) through the book; the position",
        "records the rules version in force."
      ],
      "discriminator": [
        102,
        6,
        61,
        18,
        1,
        218,
        235,
        234
      ],
      "accounts": [
        {
          "name": "trader",
          "writable": true,
          "signer": true
        },
        {
          "name": "pinnedMarket",
          "writable": true
        },
        {
          "name": "position",
          "docs": [
            "The position for the rules version in force now (the new version",
            "during a change window)."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  111,
                  115,
                  105,
                  116,
                  105,
                  111,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "pinnedMarket"
              },
              {
                "kind": "account",
                "path": "trader"
              },
              {
                "kind": "account",
                "path": "pinned_market.current_version",
                "account": "pinnedMarket"
              }
            ]
          }
        },
        {
          "name": "traderCollateral",
          "writable": true
        },
        {
          "name": "route",
          "accounts": [
            {
              "name": "pmMarket",
              "writable": true
            },
            {
              "name": "collateralMint"
            },
            {
              "name": "yesMint",
              "writable": true
            },
            {
              "name": "noMint",
              "writable": true
            },
            {
              "name": "vault",
              "writable": true
            },
            {
              "name": "book",
              "docs": [
                "market. Writable because the pm-AMM marks its swap signer writable."
              ],
              "writable": true
            },
            {
              "name": "bookCollateral",
              "writable": true
            },
            {
              "name": "bookYes",
              "writable": true
            },
            {
              "name": "bookNo",
              "writable": true
            },
            {
              "name": "daoCollateral",
              "writable": true
            },
            {
              "name": "bond",
              "writable": true
            },
            {
              "name": "pmAmmProgram",
              "address": "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y"
            },
            {
              "name": "tokenProgram",
              "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
            }
          ]
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "side",
          "type": "u8"
        },
        {
          "name": "usdcIn",
          "type": "u64"
        },
        {
          "name": "minOut",
          "type": "u64"
        }
      ]
    },
    {
      "name": "claim",
      "docs": [
        "F8: pay a position's winning shares and close it."
      ],
      "discriminator": [
        62,
        198,
        214,
        193,
        213,
        159,
        108,
        210
      ],
      "accounts": [
        {
          "name": "holder",
          "writable": true,
          "signer": true
        },
        {
          "name": "pinnedMarket",
          "relations": [
            "position"
          ]
        },
        {
          "name": "position",
          "writable": true
        },
        {
          "name": "book",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  98,
                  111,
                  111,
                  107
                ]
              },
              {
                "kind": "account",
                "path": "pinnedMarket"
              }
            ]
          }
        },
        {
          "name": "bookCollateral",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "account",
                "path": "book"
              },
              {
                "kind": "const",
                "value": [
                  6,
                  221,
                  246,
                  225,
                  215,
                  101,
                  161,
                  147,
                  217,
                  203,
                  225,
                  70,
                  206,
                  235,
                  121,
                  172,
                  28,
                  180,
                  133,
                  237,
                  95,
                  91,
                  55,
                  145,
                  58,
                  140,
                  245,
                  133,
                  126,
                  255,
                  0,
                  169
                ]
              },
              {
                "kind": "account",
                "path": "pinned_market.collateral_mint",
                "account": "pinnedMarket"
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89
              ]
            }
          }
        },
        {
          "name": "holderCollateral",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": []
    },
    {
      "name": "createMarket",
      "docs": [
        "F1: create the pm-AMM market with this program's PDA as its authority",
        "and post the creator's bond."
      ],
      "discriminator": [
        103,
        226,
        97,
        235,
        200,
        188,
        251,
        254
      ],
      "accounts": [
        {
          "name": "creator",
          "writable": true,
          "signer": true
        },
        {
          "name": "pinnedMarket",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  105,
                  110,
                  110,
                  101,
                  100
                ]
              },
              {
                "kind": "arg",
                "path": "args.market_id"
              }
            ]
          }
        },
        {
          "name": "authority",
          "docs": [
            "authority, so only this program can resolve the market."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  97,
                  117,
                  116,
                  104,
                  111,
                  114,
                  105,
                  116,
                  121
                ]
              },
              {
                "kind": "account",
                "path": "pinnedMarket"
              }
            ]
          }
        },
        {
          "name": "pmMarket",
          "writable": true
        },
        {
          "name": "collateralMint"
        },
        {
          "name": "yesMint",
          "writable": true
        },
        {
          "name": "noMint",
          "writable": true
        },
        {
          "name": "vault",
          "writable": true
        },
        {
          "name": "yesMetadata",
          "writable": true
        },
        {
          "name": "noMetadata",
          "writable": true
        },
        {
          "name": "tokenMetadataProgram"
        },
        {
          "name": "bond",
          "docs": [
            "created idempotently earlier in the same transaction. The pm-AMM pays",
            "the creator's half of every swap fee here, so trading tops it up."
          ],
          "writable": true
        },
        {
          "name": "creatorCollateral",
          "writable": true
        },
        {
          "name": "pmAmmProgram",
          "address": "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y"
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        },
        {
          "name": "rent",
          "address": "SysvarRent111111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "args",
          "type": {
            "defined": {
              "name": "createMarketArgs"
            }
          }
        }
      ]
    },
    {
      "name": "exit",
      "docs": [
        "F5: during a window, sell an older-version position's shares to the",
        "bond at the pinned price."
      ],
      "discriminator": [
        234,
        32,
        12,
        71,
        126,
        5,
        219,
        160
      ],
      "accounts": [
        {
          "name": "holder",
          "writable": true,
          "signer": true
        },
        {
          "name": "pinnedMarket",
          "writable": true,
          "relations": [
            "position"
          ]
        },
        {
          "name": "position",
          "writable": true
        },
        {
          "name": "authority",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  97,
                  117,
                  116,
                  104,
                  111,
                  114,
                  105,
                  116,
                  121
                ]
              },
              {
                "kind": "account",
                "path": "pinnedMarket"
              }
            ]
          }
        },
        {
          "name": "bond",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "account",
                "path": "authority"
              },
              {
                "kind": "const",
                "value": [
                  6,
                  221,
                  246,
                  225,
                  215,
                  101,
                  161,
                  147,
                  217,
                  203,
                  225,
                  70,
                  206,
                  235,
                  121,
                  172,
                  28,
                  180,
                  133,
                  237,
                  95,
                  91,
                  55,
                  145,
                  58,
                  140,
                  245,
                  133,
                  126,
                  255,
                  0,
                  169
                ]
              },
              {
                "kind": "account",
                "path": "pinned_market.collateral_mint",
                "account": "pinnedMarket"
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89
              ]
            }
          }
        },
        {
          "name": "holderCollateral",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": [
        {
          "name": "side",
          "type": "u8"
        },
        {
          "name": "shares",
          "type": "u64"
        }
      ]
    },
    {
      "name": "openMarket",
      "docs": [
        "F1: open trading once v1 exists and the pool has liquidity."
      ],
      "discriminator": [
        116,
        19,
        123,
        75,
        217,
        244,
        69,
        44
      ],
      "accounts": [
        {
          "name": "creator",
          "signer": true,
          "relations": [
            "pinnedMarket"
          ]
        },
        {
          "name": "pinnedMarket",
          "writable": true
        },
        {
          "name": "pmMarket",
          "relations": [
            "pinnedMarket"
          ]
        },
        {
          "name": "book",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  98,
                  111,
                  111,
                  107
                ]
              },
              {
                "kind": "account",
                "path": "pinnedMarket"
              }
            ]
          }
        },
        {
          "name": "bookCollateral",
          "docs": [
            "the same transaction."
          ]
        },
        {
          "name": "bookYes"
        },
        {
          "name": "bookNo"
        }
      ],
      "args": []
    },
    {
      "name": "publishRules",
      "docs": [
        "F1: publish rules v1 (1–6 numbered clauses) and store their hash."
      ],
      "discriminator": [
        213,
        245,
        134,
        186,
        168,
        25,
        143,
        233
      ],
      "accounts": [
        {
          "name": "creator",
          "writable": true,
          "signer": true,
          "relations": [
            "pinnedMarket"
          ]
        },
        {
          "name": "pinnedMarket",
          "writable": true
        },
        {
          "name": "rules",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  117,
                  108,
                  101,
                  115
                ]
              },
              {
                "kind": "account",
                "path": "pinnedMarket"
              },
              {
                "kind": "const",
                "value": [
                  1,
                  0
                ]
              }
            ]
          }
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "clauses",
          "type": {
            "vec": "string"
          }
        }
      ]
    },
    {
      "name": "resolve",
      "docs": [
        "F7: after the end time and any window, resolve citing a clause of the",
        "version in force; the book redeems its shares."
      ],
      "discriminator": [
        246,
        150,
        236,
        206,
        108,
        63,
        58,
        10
      ],
      "accounts": [
        {
          "name": "creator",
          "signer": true,
          "relations": [
            "pinnedMarket"
          ]
        },
        {
          "name": "pinnedMarket",
          "writable": true
        },
        {
          "name": "rules",
          "docs": [
            "The rules in force: the resolution must cite one of its clauses."
          ],
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  117,
                  108,
                  101,
                  115
                ]
              },
              {
                "kind": "account",
                "path": "pinnedMarket"
              },
              {
                "kind": "account",
                "path": "pinned_market.current_version",
                "account": "pinnedMarket"
              }
            ]
          }
        },
        {
          "name": "authority",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  97,
                  117,
                  116,
                  104,
                  111,
                  114,
                  105,
                  116,
                  121
                ]
              },
              {
                "kind": "account",
                "path": "pinnedMarket"
              }
            ]
          }
        },
        {
          "name": "pmMarket",
          "writable": true,
          "relations": [
            "pinnedMarket"
          ]
        },
        {
          "name": "collateralMint",
          "relations": [
            "pinnedMarket"
          ]
        },
        {
          "name": "yesMint",
          "writable": true,
          "relations": [
            "pinnedMarket"
          ]
        },
        {
          "name": "noMint",
          "writable": true,
          "relations": [
            "pinnedMarket"
          ]
        },
        {
          "name": "vault",
          "writable": true
        },
        {
          "name": "book",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  98,
                  111,
                  111,
                  107
                ]
              },
              {
                "kind": "account",
                "path": "pinnedMarket"
              }
            ]
          }
        },
        {
          "name": "bookYes",
          "docs": [
            "closes it once empty."
          ],
          "writable": true
        },
        {
          "name": "bookNo",
          "writable": true
        },
        {
          "name": "bookCollateral",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "account",
                "path": "book"
              },
              {
                "kind": "const",
                "value": [
                  6,
                  221,
                  246,
                  225,
                  215,
                  101,
                  161,
                  147,
                  217,
                  203,
                  225,
                  70,
                  206,
                  235,
                  121,
                  172,
                  28,
                  180,
                  133,
                  237,
                  95,
                  91,
                  55,
                  145,
                  58,
                  140,
                  245,
                  133,
                  126,
                  255,
                  0,
                  169
                ]
              },
              {
                "kind": "account",
                "path": "collateralMint"
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89
              ]
            }
          }
        },
        {
          "name": "pmAmmProgram",
          "address": "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y"
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": [
        {
          "name": "outcome",
          "type": "u8"
        },
        {
          "name": "clauseIndex",
          "type": "u8"
        }
      ]
    },
    {
      "name": "samplePrice",
      "docs": [
        "F3: anyone may record the pool's price."
      ],
      "discriminator": [
        15,
        172,
        110,
        234,
        15,
        105,
        46,
        55
      ],
      "accounts": [
        {
          "name": "pinnedMarket",
          "writable": true
        },
        {
          "name": "pmMarket",
          "relations": [
            "pinnedMarket"
          ]
        }
      ],
      "args": []
    },
    {
      "name": "sell",
      "docs": [
        "F12: sell a position's shares back to the pool."
      ],
      "discriminator": [
        51,
        230,
        133,
        164,
        1,
        127,
        131,
        173
      ],
      "accounts": [
        {
          "name": "trader",
          "writable": true,
          "signer": true
        },
        {
          "name": "pinnedMarket",
          "writable": true,
          "relations": [
            "position"
          ]
        },
        {
          "name": "position",
          "writable": true
        },
        {
          "name": "traderCollateral",
          "writable": true
        },
        {
          "name": "route",
          "accounts": [
            {
              "name": "pmMarket",
              "writable": true
            },
            {
              "name": "collateralMint"
            },
            {
              "name": "yesMint",
              "writable": true
            },
            {
              "name": "noMint",
              "writable": true
            },
            {
              "name": "vault",
              "writable": true
            },
            {
              "name": "book",
              "docs": [
                "market. Writable because the pm-AMM marks its swap signer writable."
              ],
              "writable": true
            },
            {
              "name": "bookCollateral",
              "writable": true
            },
            {
              "name": "bookYes",
              "writable": true
            },
            {
              "name": "bookNo",
              "writable": true
            },
            {
              "name": "daoCollateral",
              "writable": true
            },
            {
              "name": "bond",
              "writable": true
            },
            {
              "name": "pmAmmProgram",
              "address": "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y"
            },
            {
              "name": "tokenProgram",
              "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
            }
          ]
        }
      ],
      "args": [
        {
          "name": "side",
          "type": "u8"
        },
        {
          "name": "shares",
          "type": "u64"
        },
        {
          "name": "minOut",
          "type": "u64"
        }
      ]
    },
    {
      "name": "topUpBond",
      "docs": [
        "Restore coverage by adding to the bond."
      ],
      "discriminator": [
        110,
        37,
        8,
        119,
        210,
        231,
        202,
        197
      ],
      "accounts": [
        {
          "name": "creator",
          "signer": true,
          "relations": [
            "pinnedMarket"
          ]
        },
        {
          "name": "pinnedMarket",
          "writable": true
        },
        {
          "name": "authority",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  97,
                  117,
                  116,
                  104,
                  111,
                  114,
                  105,
                  116,
                  121
                ]
              },
              {
                "kind": "account",
                "path": "pinnedMarket"
              }
            ]
          }
        },
        {
          "name": "bond",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "account",
                "path": "authority"
              },
              {
                "kind": "const",
                "value": [
                  6,
                  221,
                  246,
                  225,
                  215,
                  101,
                  161,
                  147,
                  217,
                  203,
                  225,
                  70,
                  206,
                  235,
                  121,
                  172,
                  28,
                  180,
                  133,
                  237,
                  95,
                  91,
                  55,
                  145,
                  58,
                  140,
                  245,
                  133,
                  126,
                  255,
                  0,
                  169
                ]
              },
              {
                "kind": "account",
                "path": "pinned_market.collateral_mint",
                "account": "pinnedMarket"
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89
              ]
            }
          }
        },
        {
          "name": "creatorCollateral",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": [
        {
          "name": "amount",
          "type": "u64"
        }
      ]
    },
    {
      "name": "withdrawBond",
      "docs": [
        "F8: return the bond's balance and its winning shares to the creator."
      ],
      "discriminator": [
        222,
        199,
        141,
        31,
        188,
        93,
        155,
        40
      ],
      "accounts": [
        {
          "name": "creator",
          "writable": true,
          "signer": true,
          "relations": [
            "pinnedMarket"
          ]
        },
        {
          "name": "pinnedMarket",
          "writable": true
        },
        {
          "name": "authority",
          "docs": [
            "to the creator."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  97,
                  117,
                  116,
                  104,
                  111,
                  114,
                  105,
                  116,
                  121
                ]
              },
              {
                "kind": "account",
                "path": "pinnedMarket"
              }
            ]
          }
        },
        {
          "name": "bond",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "account",
                "path": "authority"
              },
              {
                "kind": "const",
                "value": [
                  6,
                  221,
                  246,
                  225,
                  215,
                  101,
                  161,
                  147,
                  217,
                  203,
                  225,
                  70,
                  206,
                  235,
                  121,
                  172,
                  28,
                  180,
                  133,
                  237,
                  95,
                  91,
                  55,
                  145,
                  58,
                  140,
                  245,
                  133,
                  126,
                  255,
                  0,
                  169
                ]
              },
              {
                "kind": "account",
                "path": "pinned_market.collateral_mint",
                "account": "pinnedMarket"
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89
              ]
            }
          }
        },
        {
          "name": "book",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  98,
                  111,
                  111,
                  107
                ]
              },
              {
                "kind": "account",
                "path": "pinnedMarket"
              }
            ]
          }
        },
        {
          "name": "bookCollateral",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "account",
                "path": "book"
              },
              {
                "kind": "const",
                "value": [
                  6,
                  221,
                  246,
                  225,
                  215,
                  101,
                  161,
                  147,
                  217,
                  203,
                  225,
                  70,
                  206,
                  235,
                  121,
                  172,
                  28,
                  180,
                  133,
                  237,
                  95,
                  91,
                  55,
                  145,
                  58,
                  140,
                  245,
                  133,
                  126,
                  255,
                  0,
                  169
                ]
              },
              {
                "kind": "account",
                "path": "pinned_market.collateral_mint",
                "account": "pinnedMarket"
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89
              ]
            }
          }
        },
        {
          "name": "creatorCollateral",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": []
    }
  ],
  "accounts": [
    {
      "name": "pinnedMarket",
      "discriminator": [
        143,
        159,
        184,
        4,
        13,
        205,
        181,
        179
      ]
    },
    {
      "name": "position",
      "discriminator": [
        170,
        188,
        143,
        228,
        122,
        64,
        247,
        208
      ]
    },
    {
      "name": "rulesVersion",
      "discriminator": [
        141,
        89,
        219,
        98,
        51,
        214,
        175,
        57
      ]
    }
  ],
  "events": [
    {
      "name": "amendmentAnnounced",
      "discriminator": [
        100,
        180,
        234,
        170,
        38,
        206,
        105,
        84
      ]
    },
    {
      "name": "bondToppedUp",
      "discriminator": [
        182,
        139,
        47,
        228,
        13,
        187,
        220,
        146
      ]
    },
    {
      "name": "bondWithdrawn",
      "discriminator": [
        111,
        192,
        154,
        231,
        58,
        115,
        130,
        103
      ]
    },
    {
      "name": "bought",
      "discriminator": [
        193,
        56,
        215,
        24,
        156,
        76,
        42,
        104
      ]
    },
    {
      "name": "claimed",
      "discriminator": [
        217,
        192,
        123,
        72,
        108,
        150,
        248,
        33
      ]
    },
    {
      "name": "exited",
      "discriminator": [
        219,
        97,
        107,
        184,
        198,
        48,
        50,
        243
      ]
    },
    {
      "name": "marketCreated",
      "discriminator": [
        88,
        184,
        130,
        231,
        226,
        84,
        6,
        58
      ]
    },
    {
      "name": "marketOpened",
      "discriminator": [
        98,
        146,
        98,
        81,
        117,
        211,
        121,
        211
      ]
    },
    {
      "name": "priceSampled",
      "discriminator": [
        114,
        199,
        155,
        129,
        33,
        128,
        76,
        48
      ]
    },
    {
      "name": "resolved",
      "discriminator": [
        148,
        46,
        187,
        66,
        35,
        1,
        255,
        147
      ]
    },
    {
      "name": "rulesPublished",
      "discriminator": [
        26,
        16,
        62,
        30,
        94,
        109,
        64,
        56
      ]
    },
    {
      "name": "sold",
      "discriminator": [
        205,
        203,
        210,
        202,
        96,
        11,
        192,
        10
      ]
    }
  ],
  "errors": [
    {
      "code": 6000,
      "name": "invalidName",
      "msg": "Market name must be 1 to 64 bytes"
    },
    {
      "code": 6001,
      "name": "seedPriceOutOfRange",
      "msg": "Seed price must be between 20% and 80%"
    },
    {
      "code": 6002,
      "name": "invalidWindow",
      "msg": "Window lengths must be between 60 seconds and 30 days"
    },
    {
      "code": 6003,
      "name": "invalidBond",
      "msg": "The bond must be above zero"
    },
    {
      "code": 6004,
      "name": "notCreator",
      "msg": "Only the market's creator can do this"
    },
    {
      "code": 6005,
      "name": "rulesAlreadyPublished",
      "msg": "Rules v1 are already published"
    },
    {
      "code": 6006,
      "name": "invalidClauseCount",
      "msg": "A rules version holds 1 to 6 clauses"
    },
    {
      "code": 6007,
      "name": "invalidClauseLength",
      "msg": "A clause holds 1 to 200 bytes"
    },
    {
      "code": 6008,
      "name": "invalidReasonLength",
      "msg": "A reason holds 1 to 120 bytes"
    },
    {
      "code": 6009,
      "name": "invalidClauseIndex",
      "msg": "Clause index out of range"
    },
    {
      "code": 6010,
      "name": "rulesNotPublished",
      "msg": "Rules v1 must be published first"
    },
    {
      "code": 6011,
      "name": "noLiquidity",
      "msg": "The pool has no liquidity yet"
    },
    {
      "code": 6012,
      "name": "notOpen",
      "msg": "The market is not open"
    },
    {
      "code": 6013,
      "name": "marketEnded",
      "msg": "The market has ended"
    },
    {
      "code": 6014,
      "name": "marketNotEnded",
      "msg": "The market has not ended yet"
    },
    {
      "code": 6015,
      "name": "windowOpen",
      "msg": "A change window is open"
    },
    {
      "code": 6016,
      "name": "windowClosed",
      "msg": "No change window is open"
    },
    {
      "code": 6017,
      "name": "notOlderVersion",
      "msg": "Only positions bought under an older rules version can exit in this window"
    },
    {
      "code": 6018,
      "name": "insufficientShares",
      "msg": "Not enough shares in this position"
    },
    {
      "code": 6019,
      "name": "zeroAmount",
      "msg": "Amount must be above zero"
    },
    {
      "code": 6020,
      "name": "coverageExceeded",
      "msg": "The bond can't cover this buy"
    },
    {
      "code": 6021,
      "name": "bondShort",
      "msg": "The bond doesn't cover the pinned shares; top it up first"
    },
    {
      "code": 6022,
      "name": "clauseNotFound",
      "msg": "The cited clause doesn't exist in the rules in force"
    },
    {
      "code": 6023,
      "name": "notResolved",
      "msg": "The market is not resolved"
    },
    {
      "code": 6024,
      "name": "invalidOutcome",
      "msg": "Outcome must be YES (1) or NO (2)"
    },
    {
      "code": 6025,
      "name": "invalidSide",
      "msg": "Side must be YES (0) or NO (1)"
    },
    {
      "code": 6026,
      "name": "invalidKind",
      "msg": "Unknown market kind"
    },
    {
      "code": 6027,
      "name": "wrongAccount",
      "msg": "Account does not belong to this market"
    },
    {
      "code": 6028,
      "name": "priceUnavailable",
      "msg": "The pool's price can't be read"
    },
    {
      "code": 6029,
      "name": "mathOverflow",
      "msg": "Arithmetic overflow"
    }
  ],
  "types": [
    {
      "name": "amendmentAnnounced",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pinnedMarket",
            "type": "pubkey"
          },
          {
            "name": "version",
            "type": "u16"
          },
          {
            "name": "changedClause",
            "type": "u8"
          },
          {
            "name": "pinYes",
            "type": "u64"
          },
          {
            "name": "marketPrice",
            "type": "u64"
          },
          {
            "name": "windowEnd",
            "type": "i64"
          },
          {
            "name": "hash",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "ts",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "bondToppedUp",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pinnedMarket",
            "type": "pubkey"
          },
          {
            "name": "amount",
            "type": "u64"
          },
          {
            "name": "ts",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "bondWithdrawn",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pinnedMarket",
            "type": "pubkey"
          },
          {
            "name": "bondBalance",
            "type": "u64"
          },
          {
            "name": "winningShares",
            "type": "u64"
          },
          {
            "name": "ts",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "bought",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pinnedMarket",
            "type": "pubkey"
          },
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "version",
            "type": "u16"
          },
          {
            "name": "side",
            "type": "u8"
          },
          {
            "name": "usdcIn",
            "type": "u64"
          },
          {
            "name": "shares",
            "type": "u64"
          },
          {
            "name": "priceAfter",
            "type": "u64"
          },
          {
            "name": "ts",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "claimed",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pinnedMarket",
            "type": "pubkey"
          },
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "version",
            "type": "u16"
          },
          {
            "name": "paid",
            "type": "u64"
          },
          {
            "name": "ts",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "createMarketArgs",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "marketId",
            "type": "u64"
          },
          {
            "name": "endTs",
            "type": "i64"
          },
          {
            "name": "name",
            "type": "string"
          },
          {
            "name": "seedPriceBps",
            "type": "u16"
          },
          {
            "name": "bond",
            "type": "u64"
          },
          {
            "name": "exitWindowSecs",
            "type": "i64"
          },
          {
            "name": "twapWindowSecs",
            "type": "i64"
          },
          {
            "name": "kind",
            "type": "u8"
          },
          {
            "name": "judge",
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "exited",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pinnedMarket",
            "type": "pubkey"
          },
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "version",
            "type": "u16"
          },
          {
            "name": "windowVersion",
            "type": "u16"
          },
          {
            "name": "side",
            "type": "u8"
          },
          {
            "name": "shares",
            "type": "u64"
          },
          {
            "name": "pinYes",
            "type": "u64"
          },
          {
            "name": "paid",
            "type": "u64"
          },
          {
            "name": "ts",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "marketCreated",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pinnedMarket",
            "type": "pubkey"
          },
          {
            "name": "pmMarket",
            "type": "pubkey"
          },
          {
            "name": "creator",
            "type": "pubkey"
          },
          {
            "name": "kind",
            "type": "u8"
          },
          {
            "name": "judge",
            "type": "pubkey"
          },
          {
            "name": "bond",
            "type": "u64"
          },
          {
            "name": "endTs",
            "type": "i64"
          },
          {
            "name": "ts",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "marketOpened",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pinnedMarket",
            "type": "pubkey"
          },
          {
            "name": "price",
            "type": "u64"
          },
          {
            "name": "ts",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "marketStatus",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "created"
          },
          {
            "name": "open"
          },
          {
            "name": "resolved"
          },
          {
            "name": "settled"
          }
        ]
      }
    },
    {
      "name": "pinnedMarket",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "marketId",
            "type": "u64"
          },
          {
            "name": "creator",
            "type": "pubkey"
          },
          {
            "name": "pmMarket",
            "type": "pubkey"
          },
          {
            "name": "collateralMint",
            "type": "pubkey"
          },
          {
            "name": "yesMint",
            "type": "pubkey"
          },
          {
            "name": "noMint",
            "type": "pubkey"
          },
          {
            "name": "kind",
            "type": "u8"
          },
          {
            "name": "judge",
            "docs": [
              "The burner a judge market was opened for (default otherwise)."
            ],
            "type": "pubkey"
          },
          {
            "name": "status",
            "type": {
              "defined": {
                "name": "marketStatus"
              }
            }
          },
          {
            "name": "createdTs",
            "type": "i64"
          },
          {
            "name": "endTs",
            "type": "i64"
          },
          {
            "name": "exitWindowSecs",
            "type": "i64"
          },
          {
            "name": "twapWindowSecs",
            "type": "i64"
          },
          {
            "name": "bondPosted",
            "docs": [
              "mUSDC posted into the bond by the creator (initial bond plus top-ups)."
            ],
            "type": "u64"
          },
          {
            "name": "currentVersion",
            "type": "u16"
          },
          {
            "name": "windowVersion",
            "docs": [
              "The change window of the latest amendment (version 0 = none yet)."
            ],
            "type": "u16"
          },
          {
            "name": "windowStart",
            "type": "i64"
          },
          {
            "name": "windowEnd",
            "type": "i64"
          },
          {
            "name": "pinYes",
            "type": "u64"
          },
          {
            "name": "pinnedYes",
            "docs": [
              "Shares held by positions in the book, by side. The bond must cover the",
              "larger of the two, because each share pays at most 1 mUSDC."
            ],
            "type": "u64"
          },
          {
            "name": "pinnedNo",
            "type": "u64"
          },
          {
            "name": "bondHeldYes",
            "docs": [
              "Shares the bond bought from exiting holders; it holds them to resolution."
            ],
            "type": "u64"
          },
          {
            "name": "bondHeldNo",
            "type": "u64"
          },
          {
            "name": "exitsPaid",
            "type": "u64"
          },
          {
            "name": "lastPrice",
            "docs": [
              "Price record: the last observed pool price and a time-weighted sum."
            ],
            "type": "u64"
          },
          {
            "name": "lastTs",
            "type": "i64"
          },
          {
            "name": "acc",
            "type": "u128"
          },
          {
            "name": "ringHead",
            "type": "u8"
          },
          {
            "name": "ringLen",
            "type": "u8"
          },
          {
            "name": "ring",
            "type": {
              "array": [
                {
                  "defined": {
                    "name": "priceEntry"
                  }
                },
                32
              ]
            }
          },
          {
            "name": "outcome",
            "type": "u8"
          },
          {
            "name": "resolvedVersion",
            "type": "u16"
          },
          {
            "name": "resolvedClause",
            "type": "u8"
          },
          {
            "name": "resolvedClauseHash",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "resolvedTs",
            "type": "i64"
          },
          {
            "name": "bookRedeemed",
            "docs": [
              "mUSDC the book received when its winning shares were redeemed."
            ],
            "type": "u64"
          },
          {
            "name": "bump",
            "type": "u8"
          },
          {
            "name": "authorityBump",
            "type": "u8"
          },
          {
            "name": "bookBump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "position",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pinnedMarket",
            "type": "pubkey"
          },
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "version",
            "docs": [
              "The rules version this position was bought under."
            ],
            "type": "u16"
          },
          {
            "name": "yes",
            "type": "u64"
          },
          {
            "name": "no",
            "type": "u64"
          },
          {
            "name": "costYes",
            "docs": [
              "mUSDC paid in, for the average cost shown to the holder."
            ],
            "type": "u64"
          },
          {
            "name": "costNo",
            "type": "u64"
          },
          {
            "name": "exitPaid",
            "type": "u64"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "priceEntry",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "ts",
            "type": "i64"
          },
          {
            "name": "acc",
            "docs": [
              "Running sum of price × seconds at `ts` (price in millionths)."
            ],
            "type": "u128"
          }
        ]
      }
    },
    {
      "name": "priceSampled",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pinnedMarket",
            "type": "pubkey"
          },
          {
            "name": "price",
            "type": "u64"
          },
          {
            "name": "ts",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "resolved",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pinnedMarket",
            "type": "pubkey"
          },
          {
            "name": "outcome",
            "type": "u8"
          },
          {
            "name": "version",
            "type": "u16"
          },
          {
            "name": "clause",
            "type": "u8"
          },
          {
            "name": "clauseHash",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "bookRedeemed",
            "type": "u64"
          },
          {
            "name": "ts",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "rulesPublished",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pinnedMarket",
            "type": "pubkey"
          },
          {
            "name": "version",
            "type": "u16"
          },
          {
            "name": "hash",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "ts",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "rulesVersion",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pinnedMarket",
            "type": "pubkey"
          },
          {
            "name": "version",
            "type": "u16"
          },
          {
            "name": "changedClause",
            "docs": [
              "Index of the clause this version replaced or added (`NO_CLAUSE` for v1)."
            ],
            "type": "u8"
          },
          {
            "name": "clauses",
            "type": {
              "vec": "string"
            }
          },
          {
            "name": "reason",
            "type": "string"
          },
          {
            "name": "hash",
            "docs": [
              "sha256 of the clause set (see `rules::clauses_hash`)."
            ],
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "announcedTs",
            "type": "i64"
          },
          {
            "name": "windowEnd",
            "type": "i64"
          },
          {
            "name": "pinYes",
            "type": "u64"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "sold",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pinnedMarket",
            "type": "pubkey"
          },
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "version",
            "type": "u16"
          },
          {
            "name": "side",
            "type": "u8"
          },
          {
            "name": "shares",
            "type": "u64"
          },
          {
            "name": "usdcOut",
            "type": "u64"
          },
          {
            "name": "priceAfter",
            "type": "u64"
          },
          {
            "name": "ts",
            "type": "i64"
          }
        ]
      }
    }
  ]
};
