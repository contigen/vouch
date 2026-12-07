/**
 * Program IDL in camelCase format in order to be used in JS/TS.
 *
 * Note that this is only a type helper and is not the actual IDL. The original
 * IDL can be found at `target/idl/vouch.json`.
 */
export type Vouch = {
  "address": "3Z7w3XnmeGTipBcKshidG1uwmJVJDSqB5smnoY3NeZHS",
  "metadata": {
    "name": "vouch",
    "version": "0.1.0",
    "spec": "0.1.0",
    "description": "Vouch: humanity-gated drops with attested claims, bonds and cashback"
  },
  "instructions": [
    {
      "name": "claimCashback",
      "discriminator": [
        37,
        58,
        35,
        126,
        190,
        53,
        228,
        197
      ],
      "accounts": [
        {
          "name": "user",
          "writable": true,
          "signer": true
        },
        {
          "name": "drop",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  100,
                  114,
                  111,
                  112
                ]
              },
              {
                "kind": "account",
                "path": "drop.creator",
                "account": "dropAccount"
              },
              {
                "kind": "account",
                "path": "drop.slug",
                "account": "dropAccount"
              }
            ]
          }
        },
        {
          "name": "cashbackVault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "drop"
              }
            ]
          }
        },
        {
          "name": "claimReceipt",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  108,
                  97,
                  105,
                  109
                ]
              },
              {
                "kind": "account",
                "path": "drop"
              },
              {
                "kind": "account",
                "path": "user"
              }
            ]
          }
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "claimVerified",
      "docs": [
        "`ed25519_ix_index` is ignored. The program finds the single ed25519 instruction that",
        "precedes this one, so wallet-inserted instructions do not matter."
      ],
      "discriminator": [
        139,
        105,
        154,
        56,
        75,
        223,
        87,
        178
      ],
      "accounts": [
        {
          "name": "user",
          "writable": true,
          "signer": true
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "drop",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  100,
                  114,
                  111,
                  112
                ]
              },
              {
                "kind": "account",
                "path": "drop.creator",
                "account": "dropAccount"
              },
              {
                "kind": "account",
                "path": "drop.slug",
                "account": "dropAccount"
              }
            ]
          }
        },
        {
          "name": "creator",
          "writable": true
        },
        {
          "name": "cashbackVault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "drop"
              }
            ]
          }
        },
        {
          "name": "claimReceipt",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  108,
                  97,
                  105,
                  109
                ]
              },
              {
                "kind": "account",
                "path": "drop"
              },
              {
                "kind": "account",
                "path": "user"
              }
            ]
          }
        },
        {
          "name": "bondEscrow",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  98,
                  111,
                  110,
                  100
                ]
              },
              {
                "kind": "account",
                "path": "drop"
              },
              {
                "kind": "account",
                "path": "user"
              }
            ]
          }
        },
        {
          "name": "instructionsSysvar",
          "address": "Sysvar1nstructions1111111111111111111111111"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "ed25519IxIndex",
          "type": "u8"
        }
      ]
    },
    {
      "name": "closeDrop",
      "discriminator": [
        179,
        36,
        175,
        45,
        105,
        230,
        234,
        147
      ],
      "accounts": [
        {
          "name": "creator",
          "writable": true,
          "signer": true
        },
        {
          "name": "drop",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  100,
                  114,
                  111,
                  112
                ]
              },
              {
                "kind": "account",
                "path": "drop.creator",
                "account": "dropAccount"
              },
              {
                "kind": "account",
                "path": "drop.slug",
                "account": "dropAccount"
              }
            ]
          }
        },
        {
          "name": "cashbackVault",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "drop"
              }
            ]
          }
        }
      ],
      "args": []
    },
    {
      "name": "createDrop",
      "discriminator": [
        157,
        142,
        145,
        247,
        92,
        73,
        59,
        48
      ],
      "accounts": [
        {
          "name": "creator",
          "writable": true,
          "signer": true
        },
        {
          "name": "drop",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  100,
                  114,
                  111,
                  112
                ]
              },
              {
                "kind": "account",
                "path": "creator"
              },
              {
                "kind": "arg",
                "path": "slug"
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
          "name": "slug",
          "type": "string"
        },
        {
          "name": "dropType",
          "type": "u8"
        },
        {
          "name": "basePriceLamports",
          "type": "u64"
        },
        {
          "name": "maxSupply",
          "type": "u32"
        },
        {
          "name": "gatedContentHash",
          "type": {
            "array": [
              "u8",
              32
            ]
          }
        }
      ]
    },
    {
      "name": "initializeConfig",
      "discriminator": [
        208,
        127,
        21,
        1,
        194,
        190,
        196,
        70
      ],
      "accounts": [
        {
          "name": "authority",
          "docs": [
            "The deployer becomes the program authority."
          ],
          "writable": true,
          "signer": true
        },
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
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
          "name": "attester",
          "type": "pubkey"
        },
        {
          "name": "cluster",
          "type": "u8"
        }
      ]
    },
    {
      "name": "refundHumanityBond",
      "discriminator": [
        242,
        93,
        74,
        200,
        186,
        181,
        106,
        198
      ],
      "accounts": [
        {
          "name": "staker",
          "writable": true,
          "signer": true
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "bondEscrow",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  98,
                  111,
                  110,
                  100
                ]
              },
              {
                "kind": "account",
                "path": "bond_escrow.drop",
                "account": "bondEscrow"
              },
              {
                "kind": "account",
                "path": "bond_escrow.staker",
                "account": "bondEscrow"
              }
            ]
          }
        }
      ],
      "args": []
    },
    {
      "name": "setAttester",
      "discriminator": [
        56,
        199,
        234,
        175,
        198,
        241,
        83,
        29
      ],
      "accounts": [
        {
          "name": "authority",
          "signer": true
        },
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        }
      ],
      "args": [
        {
          "name": "newAttester",
          "type": "pubkey"
        }
      ]
    },
    {
      "name": "setDemoMode",
      "discriminator": [
        190,
        208,
        120,
        39,
        35,
        234,
        145,
        104
      ],
      "accounts": [
        {
          "name": "authority",
          "signer": true
        },
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        }
      ],
      "args": [
        {
          "name": "on",
          "type": "bool"
        }
      ]
    },
    {
      "name": "stakeHumanityBond",
      "docs": [
        "`ed25519_ix_index` is ignored (see `claim_verified`)."
      ],
      "discriminator": [
        75,
        148,
        170,
        136,
        67,
        11,
        163,
        238
      ],
      "accounts": [
        {
          "name": "user",
          "writable": true,
          "signer": true
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "drop",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  100,
                  114,
                  111,
                  112
                ]
              },
              {
                "kind": "account",
                "path": "drop.creator",
                "account": "dropAccount"
              },
              {
                "kind": "account",
                "path": "drop.slug",
                "account": "dropAccount"
              }
            ]
          }
        },
        {
          "name": "bondEscrow",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  98,
                  111,
                  110,
                  100
                ]
              },
              {
                "kind": "account",
                "path": "drop"
              },
              {
                "kind": "account",
                "path": "user"
              }
            ]
          }
        },
        {
          "name": "claimReceipt",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  108,
                  97,
                  105,
                  109
                ]
              },
              {
                "kind": "account",
                "path": "drop"
              },
              {
                "kind": "account",
                "path": "user"
              }
            ]
          }
        },
        {
          "name": "instructionsSysvar",
          "address": "Sysvar1nstructions1111111111111111111111111"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "ed25519IxIndex",
          "type": "u8"
        }
      ]
    },
    {
      "name": "withdrawCashback",
      "discriminator": [
        72,
        206,
        129,
        45,
        39,
        62,
        126,
        187
      ],
      "accounts": [
        {
          "name": "creator",
          "writable": true,
          "signer": true
        },
        {
          "name": "drop",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  100,
                  114,
                  111,
                  112
                ]
              },
              {
                "kind": "account",
                "path": "drop.creator",
                "account": "dropAccount"
              },
              {
                "kind": "account",
                "path": "drop.slug",
                "account": "dropAccount"
              }
            ]
          }
        },
        {
          "name": "cashbackVault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "drop"
              }
            ]
          }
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
      "name": "bondEscrow",
      "discriminator": [
        182,
        117,
        23,
        95,
        149,
        75,
        177,
        19
      ]
    },
    {
      "name": "claimReceipt",
      "discriminator": [
        223,
        233,
        11,
        229,
        124,
        165,
        207,
        28
      ]
    },
    {
      "name": "dropAccount",
      "discriminator": [
        173,
        242,
        121,
        245,
        229,
        150,
        14,
        87
      ]
    },
    {
      "name": "programConfig",
      "discriminator": [
        196,
        210,
        90,
        231,
        144,
        149,
        140,
        63
      ]
    }
  ],
  "events": [
    {
      "name": "attesterRotated",
      "discriminator": [
        160,
        188,
        235,
        5,
        158,
        44,
        43,
        85
      ]
    },
    {
      "name": "bondRefunded",
      "discriminator": [
        52,
        32,
        75,
        36,
        37,
        139,
        123,
        17
      ]
    },
    {
      "name": "bondStaked",
      "discriminator": [
        152,
        57,
        210,
        94,
        172,
        130,
        236,
        200
      ]
    },
    {
      "name": "cashbackClaimed",
      "discriminator": [
        44,
        124,
        7,
        151,
        134,
        141,
        253,
        227
      ]
    },
    {
      "name": "cashbackWithdrawn",
      "discriminator": [
        66,
        55,
        25,
        129,
        52,
        251,
        200,
        225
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
      "name": "configInitialized",
      "discriminator": [
        181,
        49,
        200,
        156,
        19,
        167,
        178,
        91
      ]
    },
    {
      "name": "demoModeChanged",
      "discriminator": [
        153,
        138,
        159,
        30,
        253,
        201,
        115,
        163
      ]
    },
    {
      "name": "dropClosed",
      "discriminator": [
        90,
        249,
        70,
        157,
        223,
        97,
        236,
        223
      ]
    },
    {
      "name": "dropCreated",
      "discriminator": [
        179,
        166,
        43,
        166,
        63,
        69,
        138,
        46
      ]
    }
  ],
  "errors": [
    {
      "code": 6000,
      "name": "invalidSlug",
      "msg": "Slug must be 1 to 32 characters from a-z, 0-9 and hyphen"
    },
    {
      "code": 6001,
      "name": "invalidDropType",
      "msg": "Drop type must be 0 (waitlist) or 1 (event pass)"
    },
    {
      "code": 6002,
      "name": "invalidSupply",
      "msg": "Max supply must be greater than zero"
    },
    {
      "code": 6003,
      "name": "invalidPrice",
      "msg": "Price is not allowed for this drop type"
    },
    {
      "code": 6004,
      "name": "soldOut",
      "msg": "This drop is sold out"
    },
    {
      "code": 6005,
      "name": "dropClosed",
      "msg": "This drop is closed"
    },
    {
      "code": 6006,
      "name": "badAttestation",
      "msg": "Attestation is malformed or the ed25519 instruction is missing"
    },
    {
      "code": 6007,
      "name": "wrongAttester",
      "msg": "Attestation was not signed by the configured attester"
    },
    {
      "code": 6008,
      "name": "wrongWallet",
      "msg": "Attestation names a different wallet"
    },
    {
      "code": 6009,
      "name": "wrongDrop",
      "msg": "Attestation names a different drop"
    },
    {
      "code": 6010,
      "name": "wrongCluster",
      "msg": "Attestation is for a different cluster"
    },
    {
      "code": 6011,
      "name": "expired",
      "msg": "Attestation has expired or is not yet valid"
    },
    {
      "code": 6012,
      "name": "attestationTooLong",
      "msg": "Attestation lifetime exceeds 120 seconds"
    },
    {
      "code": 6013,
      "name": "badPriceClass",
      "msg": "Verdict, drop type and price class are not an allowed combination"
    },
    {
      "code": 6014,
      "name": "amountMismatch",
      "msg": "Attested amount differs from the derived amount"
    },
    {
      "code": 6015,
      "name": "bondMissing",
      "msg": "A matching bond escrow is required"
    },
    {
      "code": 6016,
      "name": "bondLocked",
      "msg": "The bond is still locked"
    },
    {
      "code": 6017,
      "name": "notStaker",
      "msg": "Signer is not the staker"
    },
    {
      "code": 6018,
      "name": "notAuthority",
      "msg": "Signer is not the program authority"
    },
    {
      "code": 6019,
      "name": "demoNotCompiled",
      "msg": "Demo mode is not compiled into this build"
    },
    {
      "code": 6020,
      "name": "notCreator",
      "msg": "Signer is not the drop creator"
    },
    {
      "code": 6021,
      "name": "notClosed",
      "msg": "The drop is not closed"
    },
    {
      "code": 6022,
      "name": "cashbackWindowClosed",
      "msg": "The cashback window has closed"
    },
    {
      "code": 6023,
      "name": "notEligibleForCashback",
      "msg": "This receipt is not eligible for cashback"
    },
    {
      "code": 6024,
      "name": "alreadyClaimed",
      "msg": "Already claimed"
    },
    {
      "code": 6025,
      "name": "withdrawTooEarly",
      "msg": "The creator cannot withdraw yet"
    },
    {
      "code": 6026,
      "name": "receiptExists",
      "msg": "A claim receipt already exists for this wallet and drop"
    },
    {
      "code": 6027,
      "name": "mathOverflow",
      "msg": "Arithmetic overflow"
    }
  ],
  "types": [
    {
      "name": "attesterRotated",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "oldAttester",
            "type": "pubkey"
          },
          {
            "name": "newAttester",
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "bondEscrow",
      "docs": [
        "Seeds: `[b\"bond\", drop, user]`. Holds the bond in its own lamports on top of rent."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "staker",
            "type": "pubkey"
          },
          {
            "name": "drop",
            "type": "pubkey"
          },
          {
            "name": "lamports",
            "type": "u64"
          },
          {
            "name": "stakedAt",
            "type": "i64"
          },
          {
            "name": "unlockTimestamp",
            "type": "i64"
          },
          {
            "name": "refunded",
            "type": "bool"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "bondRefunded",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "drop",
            "type": "pubkey"
          },
          {
            "name": "wallet",
            "type": "pubkey"
          },
          {
            "name": "lamports",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "bondStaked",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "drop",
            "type": "pubkey"
          },
          {
            "name": "wallet",
            "type": "pubkey"
          },
          {
            "name": "lamports",
            "type": "u64"
          },
          {
            "name": "unlockTimestamp",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "cashbackClaimed",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "drop",
            "type": "pubkey"
          },
          {
            "name": "wallet",
            "type": "pubkey"
          },
          {
            "name": "lamports",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "cashbackWithdrawn",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "drop",
            "type": "pubkey"
          },
          {
            "name": "wallet",
            "type": "pubkey"
          },
          {
            "name": "lamports",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "claimReceipt",
      "docs": [
        "Seeds: `[b\"claim\", drop, user]`"
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "drop",
            "type": "pubkey"
          },
          {
            "name": "user",
            "type": "pubkey"
          },
          {
            "name": "verdict",
            "type": "u8"
          },
          {
            "name": "score",
            "type": "u8"
          },
          {
            "name": "priceClass",
            "type": "u8"
          },
          {
            "name": "paidLamports",
            "type": "u64"
          },
          {
            "name": "isSurge",
            "type": "bool"
          },
          {
            "name": "cashbackClaimed",
            "type": "bool"
          },
          {
            "name": "claimedAt",
            "type": "i64"
          },
          {
            "name": "bump",
            "type": "u8"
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
            "name": "drop",
            "type": "pubkey"
          },
          {
            "name": "wallet",
            "type": "pubkey"
          },
          {
            "name": "lamports",
            "type": "u64"
          },
          {
            "name": "verdict",
            "type": "u8"
          },
          {
            "name": "priceClass",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "configInitialized",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "authority",
            "type": "pubkey"
          },
          {
            "name": "attester",
            "type": "pubkey"
          },
          {
            "name": "cluster",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "demoModeChanged",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "authority",
            "type": "pubkey"
          },
          {
            "name": "demoMode",
            "type": "bool"
          }
        ]
      }
    },
    {
      "name": "dropAccount",
      "docs": [
        "Seeds: `[b\"drop\", creator, slug]`"
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "creator",
            "type": "pubkey"
          },
          {
            "name": "slug",
            "type": "string"
          },
          {
            "name": "dropType",
            "type": "u8"
          },
          {
            "name": "basePriceLamports",
            "type": "u64"
          },
          {
            "name": "maxSupply",
            "type": "u32"
          },
          {
            "name": "claimedCount",
            "type": "u32"
          },
          {
            "name": "humansVerifiedCount",
            "type": "u32"
          },
          {
            "name": "botsBlockedCount",
            "type": "u32"
          },
          {
            "name": "cashbackPoolLamports",
            "type": "u64"
          },
          {
            "name": "gatedContentHash",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "createdAt",
            "type": "i64"
          },
          {
            "name": "closedAt",
            "docs": [
              "0 while open."
            ],
            "type": "i64"
          },
          {
            "name": "cashbackSnapshotLamports",
            "type": "u64"
          },
          {
            "name": "snapshotHumans",
            "type": "u32"
          },
          {
            "name": "cashbackPaidLamports",
            "type": "u64"
          },
          {
            "name": "creatorWithdrawn",
            "type": "bool"
          },
          {
            "name": "bump",
            "type": "u8"
          },
          {
            "name": "vaultBump",
            "docs": [
              "Bump of the system-owned cashback vault PDA `[b\"vault\", drop]`."
            ],
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "dropClosed",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "drop",
            "type": "pubkey"
          },
          {
            "name": "wallet",
            "type": "pubkey"
          },
          {
            "name": "lamports",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "dropCreated",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "drop",
            "type": "pubkey"
          },
          {
            "name": "wallet",
            "type": "pubkey"
          },
          {
            "name": "lamports",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "programConfig",
      "docs": [
        "Seeds: `[b\"config\"]`"
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "authority",
            "type": "pubkey"
          },
          {
            "name": "attester",
            "type": "pubkey"
          },
          {
            "name": "cluster",
            "type": "u8"
          },
          {
            "name": "demoMode",
            "type": "bool"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    }
  ],
  "constants": [
    {
      "name": "explorerMin",
      "type": "u8",
      "value": "30"
    },
    {
      "name": "verifiedMin",
      "type": "u8",
      "value": "60"
    }
  ]
};
