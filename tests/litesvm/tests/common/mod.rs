//! Shared LiteSVM setup: the real pm-AMM and Metaplex binaries (dumped from
//! devnet), the pinned_terms program built by `anchor build`, a 6-decimal
//! collateral mint standing in for mUSDC, and instruction builders.
#![allow(dead_code)]

use anchor_lang::{AccountDeserialize, InstructionData, ToAccountMetas};
use anchor_lang::prelude::Pubkey;
use anchor_lang::solana_program::instruction::{AccountMeta, Instruction};
use litesvm::types::{FailedTransactionMetadata, TransactionMetadata};
use litesvm::LiteSVM;
use solana_account::Account;
use solana_clock::Clock;
use solana_compute_budget_interface::ComputeBudgetInstruction;
use solana_keypair::Keypair;
use solana_message::Message;
use solana_signer::Signer;
use solana_transaction::Transaction;
use spl_associated_token_account_interface::address::get_associated_token_address;
use spl_associated_token_account_interface::instruction::create_associated_token_account_idempotent;

#[allow(unused_imports)]
pub use pinned_terms::state::{PinnedMarket, Position, RulesVersion, PRICE_SCALE};
#[allow(unused_imports)]
pub use pinned_terms::errors::PinnedError;

pub const USDC: u64 = 1_000_000;
pub const TOKEN_PROGRAM: Pubkey = anchor_spl::token::ID;
pub const MPL: Pubkey = anchor_lang::pubkey!("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");
pub const PROTOCOL_DAO: Pubkey = anchor_lang::pubkey!("4qXyczAr5DuBVaHUwmZT5Xt6hgQ6RwqBYcFGtrv8QEph");
pub const START_TS: i64 = 1_765_000_000;

pub const CLAUSES: [&str; 3] = [
    "Resolves YES if SOL trades above the threshold on Coinbase SOL-USD at any time before 00:00 UTC on 15 Dec 2026.",
    "Threshold: $90, set when the market opens.",
    "If Coinbase is unavailable, Kraken SOL/USD is used.",
];
pub const CLAUSE_1_V2: &str = "Resolves YES if SOL's daily close on Coinbase SOL-USD is above the threshold on any day before 00:00 UTC on 15 Dec 2026.";

pub struct Env {
    pub svm: LiteSVM,
    pub mint: Keypair,
    pub mint_authority: Keypair,
    pub max_tx_size: usize,
}

pub struct MarketKeys {
    pub market_id: u64,
    pub pinned: Pubkey,
    pub authority: Pubkey,
    pub book: Pubkey,
    pub pm_market: Pubkey,
    pub yes_mint: Pubkey,
    pub no_mint: Pubkey,
    pub vault: Pubkey,
    pub yes_metadata: Pubkey,
    pub no_metadata: Pubkey,
    pub bond: Pubkey,
    pub book_collateral: Pubkey,
    pub book_yes: Pubkey,
    pub book_no: Pubkey,
    pub dao: Pubkey,
}

fn fixture(name: &str) -> String {
    format!("{}/../fixtures/{}", env!("CARGO_MANIFEST_DIR"), name)
}

impl Env {
    pub fn new() -> Self {
        let mut svm = LiteSVM::new();
        svm.add_program_from_file(pm_amm::ID, fixture("pm_amm.so"))
            .expect("tests/fixtures/pm_amm.so: run scripts/fetch-programs.sh");
        svm.add_program_from_file(MPL, fixture("mpl_token_metadata.so"))
            .expect("tests/fixtures/mpl_token_metadata.so: run scripts/fetch-programs.sh");
        let program = format!("{}/../../target/deploy/pinned_terms.so", env!("CARGO_MANIFEST_DIR"));
        let elf = std::fs::read(&program).expect("target/deploy/pinned_terms.so: run scripts/build-program.sh");
        // Test the binary that gets deployed: devnet takes only SBPF v3 programs.
        assert_eq!(u32::from_le_bytes(elf[48..52].try_into().unwrap()), 3, "{program} is not SBPF v3: run scripts/build-program.sh");
        svm.add_program(pinned_terms::ID, &elf).expect("loads the SBPF v3 program");
        let mut clock: Clock = svm.get_sysvar();
        clock.unix_timestamp = START_TS;
        svm.set_sysvar(&clock);

        let mint = Keypair::new();
        let mint_authority = Keypair::new();
        let mut env = Env { svm, mint, mint_authority, max_tx_size: 0 };
        env.svm.airdrop(&env.mint_authority.pubkey(), 10_000_000_000).unwrap();
        let rent = env.svm.minimum_balance_for_rent_exemption(82);
        let ixs = vec![
            anchor_lang::solana_program::system_instruction::create_account(
                &env.mint_authority.pubkey(),
                &env.mint.pubkey(),
                rent,
                82,
                &TOKEN_PROGRAM,
            ),
            spl_token_interface::instruction::initialize_mint2(
                &TOKEN_PROGRAM,
                &env.mint.pubkey(),
                &env.mint_authority.pubkey(),
                None,
                6,
            )
            .unwrap(),
        ];
        let ma = env.mint_authority.insecure_clone();
        let m = env.mint.insecure_clone();
        env.send(&ixs, &ma, &[&m]).unwrap();
        // The protocol DAO's fee account must exist for any swap.
        let dao = Keypair::new();
        env.svm.airdrop(&dao.pubkey(), 1_000_000_000).unwrap();
        let ix = create_associated_token_account_idempotent(
            &dao.pubkey(),
            &PROTOCOL_DAO,
            &env.mint.pubkey(),
            &TOKEN_PROGRAM,
        );
        env.send(&[ix], &dao, &[]).unwrap();
        env
    }

    pub fn now(&self) -> i64 {
        self.svm.get_sysvar::<Clock>().unix_timestamp
    }

    pub fn warp(&mut self, secs: i64) {
        let mut clock: Clock = self.svm.get_sysvar();
        clock.unix_timestamp += secs;
        clock.slot += (secs.max(1) as u64) * 2;
        self.svm.set_sysvar(&clock);
        self.svm.expire_blockhash();
    }

    /// Sends `ixs` with a raised compute limit; `payer` signs and pays.
    pub fn send(
        &mut self,
        ixs: &[Instruction],
        payer: &Keypair,
        extra: &[&Keypair],
    ) -> Result<TransactionMetadata, FailedTransactionMetadata> {
        let mut all = vec![ComputeBudgetInstruction::set_compute_unit_limit(1_400_000)];
        all.extend_from_slice(ixs);
        let mut signers: Vec<&Keypair> = vec![payer];
        signers.extend_from_slice(extra);
        let msg = Message::new(&all, Some(&payer.pubkey()));
        // A real cluster refuses transactions over 1,232 bytes; LiteSVM doesn't.
        let size = 1 + 64 * signers.len() + msg.serialize().len();
        assert!(size <= 1232, "transaction is {size} bytes, over the 1,232-byte limit");
        self.max_tx_size = self.max_tx_size.max(size);
        let tx = Transaction::new(&signers, msg, self.svm.latest_blockhash());
        let res = self.svm.send_transaction(tx);
        self.svm.expire_blockhash();
        res
    }

    /// A wallet with SOL and `usdc` units of collateral.
    pub fn user(&mut self, usdc: u64) -> Keypair {
        let kp = Keypair::new();
        self.svm.airdrop(&kp.pubkey(), 2_000_000_000).unwrap();
        let ata = get_associated_token_address(&kp.pubkey(), &self.mint.pubkey());
        let ixs = vec![
            create_associated_token_account_idempotent(
                &kp.pubkey(),
                &kp.pubkey(),
                &self.mint.pubkey(),
                &TOKEN_PROGRAM,
            ),
            spl_token_interface::instruction::mint_to(
                &TOKEN_PROGRAM,
                &self.mint.pubkey(),
                &ata,
                &self.mint_authority.pubkey(),
                &[],
                usdc,
            )
            .unwrap(),
        ];
        let ma = self.mint_authority.insecure_clone();
        self.send(&ixs, &kp, &[&ma]).unwrap();
        kp
    }

    pub fn token_balance(&self, ata: &Pubkey) -> u64 {
        match self.svm.get_account(ata) {
            Some(a) if a.data.len() >= 72 => u64::from_le_bytes(a.data[64..72].try_into().unwrap()),
            _ => 0,
        }
    }

    pub fn usdc_of(&self, owner: &Pubkey) -> u64 {
        self.token_balance(&get_associated_token_address(owner, &self.mint.pubkey()))
    }

    pub fn account<T: AccountDeserialize>(&self, key: &Pubkey) -> T {
        let acc: Account = self.svm.get_account(key).expect("account exists");
        T::try_deserialize(&mut acc.data.as_slice()).expect("deserializes")
    }

    pub fn exists(&self, key: &Pubkey) -> bool {
        self.svm.get_account(key).map(|a| a.lamports > 0).unwrap_or(false)
    }

    pub fn pinned(&self, k: &MarketKeys) -> PinnedMarket {
        self.account(&k.pinned)
    }

    pub fn pm(&self, k: &MarketKeys) -> pm_amm::state::Market {
        self.account(&k.pm_market)
    }

    pub fn keys(&self, market_id: u64) -> MarketKeys {
        let pid = pinned_terms::ID;
        let (pinned, _) = Pubkey::find_program_address(&[b"pinned", &market_id.to_le_bytes()], &pid);
        let (authority, _) = Pubkey::find_program_address(&[b"authority", pinned.as_ref()], &pid);
        let (book, _) = Pubkey::find_program_address(&[b"book", pinned.as_ref()], &pid);
        let (pm_market, _) =
            Pubkey::find_program_address(&[b"market", &market_id.to_le_bytes()], &pm_amm::ID);
        let (yes_mint, _) = Pubkey::find_program_address(&[b"yes_mint", pm_market.as_ref()], &pm_amm::ID);
        let (no_mint, _) = Pubkey::find_program_address(&[b"no_mint", pm_market.as_ref()], &pm_amm::ID);
        let (vault, _) = Pubkey::find_program_address(&[b"vault", pm_market.as_ref()], &pm_amm::ID);
        let md = |m: &Pubkey| Pubkey::find_program_address(&[b"metadata", MPL.as_ref(), m.as_ref()], &MPL).0;
        let mint = self.mint.pubkey();
        MarketKeys {
            market_id,
            pinned,
            authority,
            book,
            pm_market,
            yes_mint,
            no_mint,
            vault,
            yes_metadata: md(&yes_mint),
            no_metadata: md(&no_mint),
            bond: get_associated_token_address(&authority, &mint),
            book_collateral: get_associated_token_address(&book, &mint),
            book_yes: get_associated_token_address(&book, &yes_mint),
            book_no: get_associated_token_address(&book, &no_mint),
            dao: get_associated_token_address(&PROTOCOL_DAO, &mint),
        }
    }

    pub fn rules_key(&self, k: &MarketKeys, version: u16) -> Pubkey {
        Pubkey::find_program_address(
            &[b"rules", k.pinned.as_ref(), &version.to_le_bytes()],
            &pinned_terms::ID,
        )
        .0
    }

    pub fn position_key(&self, k: &MarketKeys, owner: &Pubkey, version: u16) -> Pubkey {
        Pubkey::find_program_address(
            &[b"position", k.pinned.as_ref(), owner.as_ref(), &version.to_le_bytes()],
            &pinned_terms::ID,
        )
        .0
    }

    // ---- pinned_terms instructions ----

    pub fn ix_create(&self, creator: &Pubkey, k: &MarketKeys, args: pinned_terms::CreateMarketArgs) -> Vec<Instruction> {
        let accounts = pinned_terms::accounts::CreateMarket {
            creator: *creator,
            pinned_market: k.pinned,
            authority: k.authority,
            pm_market: k.pm_market,
            collateral_mint: self.mint.pubkey(),
            yes_mint: k.yes_mint,
            no_mint: k.no_mint,
            vault: k.vault,
            yes_metadata: k.yes_metadata,
            no_metadata: k.no_metadata,
            token_metadata_program: MPL,
            bond: k.bond,
            creator_collateral: get_associated_token_address(creator, &self.mint.pubkey()),
            pm_amm_program: pm_amm::ID,
            token_program: TOKEN_PROGRAM,
            system_program: anchor_lang::system_program::ID,
            rent: anchor_lang::pubkey!("SysvarRent111111111111111111111111111111111"),
        };
        vec![
            create_associated_token_account_idempotent(creator, &k.authority, &self.mint.pubkey(), &TOKEN_PROGRAM),
            Instruction {
                program_id: pinned_terms::ID,
                accounts: accounts.to_account_metas(None),
                data: pinned_terms::instruction::CreateMarket { args }.data(),
            },
        ]
    }

    pub fn ix_publish(&self, creator: &Pubkey, k: &MarketKeys, clauses: Vec<String>) -> Instruction {
        Instruction {
            program_id: pinned_terms::ID,
            accounts: pinned_terms::accounts::PublishRules {
                creator: *creator,
                pinned_market: k.pinned,
                rules: self.rules_key(k, 1),
                system_program: anchor_lang::system_program::ID,
            }
            .to_account_metas(None),
            data: pinned_terms::instruction::PublishRules { clauses }.data(),
        }
    }

    pub fn ix_deposit(&self, lp: &Pubkey, k: &MarketKeys, amount: u64) -> Instruction {
        let (lp_position, _) =
            Pubkey::find_program_address(&[b"lp", k.pm_market.as_ref(), lp.as_ref()], &pm_amm::ID);
        Instruction {
            program_id: pm_amm::ID,
            accounts: pm_amm::accounts::DepositLiquidity {
                signer: *lp,
                market: k.pm_market,
                collateral_mint: self.mint.pubkey(),
                vault: k.vault,
                user_collateral: get_associated_token_address(lp, &self.mint.pubkey()),
                lp_position,
                system_program: anchor_lang::system_program::ID,
                token_program: TOKEN_PROGRAM,
            }
            .to_account_metas(None),
            data: pm_amm::instruction::DepositLiquidity { amount }.data(),
        }
    }

    pub fn ix_open(&self, creator: &Pubkey, k: &MarketKeys) -> Vec<Instruction> {
        let mint = self.mint.pubkey();
        vec![
            create_associated_token_account_idempotent(creator, &k.book, &mint, &TOKEN_PROGRAM),
            create_associated_token_account_idempotent(creator, &k.book, &k.yes_mint, &TOKEN_PROGRAM),
            create_associated_token_account_idempotent(creator, &k.book, &k.no_mint, &TOKEN_PROGRAM),
            Instruction {
                program_id: pinned_terms::ID,
                accounts: pinned_terms::accounts::OpenMarket {
                    creator: *creator,
                    pinned_market: k.pinned,
                    pm_market: k.pm_market,
                    book: k.book,
                    book_collateral: k.book_collateral,
                    book_yes: k.book_yes,
                    book_no: k.book_no,
                }
                .to_account_metas(None),
                data: pinned_terms::instruction::OpenMarket {}.data(),
            },
        ]
    }

    fn route(&self, k: &MarketKeys) -> pinned_terms::accounts::Route {
        pinned_terms::accounts::Route {
            pm_market: k.pm_market,
            collateral_mint: self.mint.pubkey(),
            yes_mint: k.yes_mint,
            no_mint: k.no_mint,
            vault: k.vault,
            book: k.book,
            book_collateral: k.book_collateral,
            book_yes: k.book_yes,
            book_no: k.book_no,
            dao_collateral: k.dao,
            bond: k.bond,
            pm_amm_program: pm_amm::ID,
            token_program: TOKEN_PROGRAM,
        }
    }

    pub fn ix_buy(&self, trader: &Pubkey, k: &MarketKeys, side: u8, usdc_in: u64, min_out: u64) -> Instruction {
        let version = self.pinned(k).current_version;
        Instruction {
            program_id: pinned_terms::ID,
            accounts: pinned_terms::accounts::Buy {
                trader: *trader,
                pinned_market: k.pinned,
                position: self.position_key(k, trader, version),
                trader_collateral: get_associated_token_address(trader, &self.mint.pubkey()),
                route: self.route(k),
                system_program: anchor_lang::system_program::ID,
            }
            .to_account_metas(None),
            data: pinned_terms::instruction::Buy { side, usdc_in, min_out }.data(),
        }
    }

    pub fn ix_sell(&self, trader: &Pubkey, k: &MarketKeys, version: u16, side: u8, shares: u64, min_out: u64) -> Instruction {
        Instruction {
            program_id: pinned_terms::ID,
            accounts: pinned_terms::accounts::Sell {
                trader: *trader,
                pinned_market: k.pinned,
                position: self.position_key(k, trader, version),
                trader_collateral: get_associated_token_address(trader, &self.mint.pubkey()),
                route: self.route(k),
            }
            .to_account_metas(None),
            data: pinned_terms::instruction::Sell { side, shares, min_out }.data(),
        }
    }

    pub fn ix_sample(&self, k: &MarketKeys) -> Instruction {
        Instruction {
            program_id: pinned_terms::ID,
            accounts: pinned_terms::accounts::SamplePrice { pinned_market: k.pinned, pm_market: k.pm_market }
                .to_account_metas(None),
            data: pinned_terms::instruction::SamplePrice {}.data(),
        }
    }

    pub fn ix_announce(&self, creator: &Pubkey, k: &MarketKeys, clause_index: u8, text: &str, reason: &str) -> Instruction {
        let v = self.pinned(k).current_version;
        Instruction {
            program_id: pinned_terms::ID,
            accounts: pinned_terms::accounts::AnnounceAmendment {
                creator: *creator,
                pinned_market: k.pinned,
                prev_rules: self.rules_key(k, v),
                new_rules: self.rules_key(k, v + 1),
                pm_market: k.pm_market,
                bond: k.bond,
                system_program: anchor_lang::system_program::ID,
            }
            .to_account_metas(None),
            data: pinned_terms::instruction::AnnounceAmendment {
                clause_index,
                text: text.to_string(),
                reason: reason.to_string(),
            }
            .data(),
        }
    }

    pub fn ix_exit(&self, holder: &Pubkey, k: &MarketKeys, version: u16, side: u8, shares: u64) -> Instruction {
        Instruction {
            program_id: pinned_terms::ID,
            accounts: pinned_terms::accounts::Exit {
                holder: *holder,
                pinned_market: k.pinned,
                position: self.position_key(k, holder, version),
                authority: k.authority,
                bond: k.bond,
                holder_collateral: get_associated_token_address(holder, &self.mint.pubkey()),
                token_program: TOKEN_PROGRAM,
            }
            .to_account_metas(None),
            data: pinned_terms::instruction::Exit { side, shares }.data(),
        }
    }

    pub fn ix_top_up(&self, creator: &Pubkey, k: &MarketKeys, amount: u64) -> Instruction {
        Instruction {
            program_id: pinned_terms::ID,
            accounts: pinned_terms::accounts::TopUpBond {
                creator: *creator,
                pinned_market: k.pinned,
                authority: k.authority,
                bond: k.bond,
                creator_collateral: get_associated_token_address(creator, &self.mint.pubkey()),
                token_program: TOKEN_PROGRAM,
            }
            .to_account_metas(None),
            data: pinned_terms::instruction::TopUpBond { amount }.data(),
        }
    }

    pub fn ix_resolve(&self, creator: &Pubkey, k: &MarketKeys, outcome: u8, clause_index: u8) -> Instruction {
        let v = self.pinned(k).current_version;
        Instruction {
            program_id: pinned_terms::ID,
            accounts: pinned_terms::accounts::Resolve {
                creator: *creator,
                pinned_market: k.pinned,
                rules: self.rules_key(k, v),
                authority: k.authority,
                pm_market: k.pm_market,
                collateral_mint: self.mint.pubkey(),
                yes_mint: k.yes_mint,
                no_mint: k.no_mint,
                vault: k.vault,
                book: k.book,
                book_yes: k.book_yes,
                book_no: k.book_no,
                book_collateral: k.book_collateral,
                pm_amm_program: pm_amm::ID,
                token_program: TOKEN_PROGRAM,
            }
            .to_account_metas(None),
            data: pinned_terms::instruction::Resolve { outcome, clause_index }.data(),
        }
    }

    pub fn ix_claim(&self, holder: &Pubkey, k: &MarketKeys, version: u16) -> Instruction {
        Instruction {
            program_id: pinned_terms::ID,
            accounts: pinned_terms::accounts::Claim {
                holder: *holder,
                pinned_market: k.pinned,
                position: self.position_key(k, holder, version),
                book: k.book,
                book_collateral: k.book_collateral,
                holder_collateral: get_associated_token_address(holder, &self.mint.pubkey()),
                token_program: TOKEN_PROGRAM,
            }
            .to_account_metas(None),
            data: pinned_terms::instruction::Claim {}.data(),
        }
    }

    pub fn ix_withdraw(&self, creator: &Pubkey, k: &MarketKeys) -> Instruction {
        Instruction {
            program_id: pinned_terms::ID,
            accounts: pinned_terms::accounts::WithdrawBond {
                creator: *creator,
                pinned_market: k.pinned,
                authority: k.authority,
                bond: k.bond,
                book: k.book,
                book_collateral: k.book_collateral,
                creator_collateral: get_associated_token_address(creator, &self.mint.pubkey()),
                token_program: TOKEN_PROGRAM,
                system_program: anchor_lang::system_program::ID,
            }
            .to_account_metas(None),
            data: pinned_terms::instruction::WithdrawBond {}.data(),
        }
    }

    /// A direct pm-AMM swap (not routed), as the team's market maker trades;
    /// the bond still receives the creator's fee share.
    pub fn ix_direct_swap(&self, trader: &Pubkey, k: &MarketKeys, direction: pm_amm::SwapDirection, amount_in: u64) -> Vec<Instruction> {
        let mint = self.mint.pubkey();
        vec![
            create_associated_token_account_idempotent(trader, trader, &k.yes_mint, &TOKEN_PROGRAM),
            create_associated_token_account_idempotent(trader, trader, &k.no_mint, &TOKEN_PROGRAM),
            Instruction {
                program_id: pm_amm::ID,
                accounts: pm_amm::accounts::Swap {
                    signer: *trader,
                    market: k.pm_market,
                    collateral_mint: mint,
                    yes_mint: k.yes_mint,
                    no_mint: k.no_mint,
                    vault: k.vault,
                    user_collateral: get_associated_token_address(trader, &mint),
                    user_yes: get_associated_token_address(trader, &k.yes_mint),
                    user_no: get_associated_token_address(trader, &k.no_mint),
                    dao_usdc: k.dao,
                    creator_usdc: Some(k.bond),
                    token_program: TOKEN_PROGRAM,
                }
                .to_account_metas(None),
                data: pm_amm::instruction::Swap { direction, amount_in, min_output: 0 }.data(),
            },
        ]
    }

    /// The pm-AMM's `resolve_market`, signed by any key other than the PDA.
    pub fn ix_pm_resolve(&self, signer: &Pubkey, k: &MarketKeys) -> Instruction {
        Instruction {
            program_id: pm_amm::ID,
            accounts: pm_amm::accounts::ResolveMarket { signer: *signer, market: k.pm_market }.to_account_metas(None),
            data: pm_amm::instruction::ResolveMarket { winning_side: pm_amm::state::Side::Yes }.data(),
        }
    }

    /// Creates, publishes v1, seeds liquidity and opens a market; returns its keys.
    pub fn open_market(&mut self, creator: &Keypair, market_id: u64, opts: MarketOpts) -> MarketKeys {
        let k = self.keys(market_id);
        let now = self.now();
        let args = pinned_terms::CreateMarketArgs {
            market_id,
            end_ts: now + opts.duration_secs,
            name: "Will SOL trade above $90 before 15 Dec 2026?".to_string(),
            seed_price_bps: opts.seed_bps,
            bond: opts.bond,
            exit_window_secs: opts.exit_window_secs,
            twap_window_secs: opts.twap_window_secs,
            kind: 1,
            judge: Pubkey::default(),
        };
        let ixs = self.ix_create(&creator.pubkey(), &k, args);
        self.send(&ixs, creator, &[]).expect("create_market");
        let ix = self.ix_publish(&creator.pubkey(), &k, CLAUSES.iter().map(|s| s.to_string()).collect());
        self.send(&[ix], creator, &[]).expect("publish_rules");
        let mut ixs = vec![self.ix_deposit(&creator.pubkey(), &k, opts.liquidity)];
        ixs.extend(self.ix_open(&creator.pubkey(), &k));
        self.send(&ixs, creator, &[]).expect("deposit + open_market");
        k
    }
}

#[derive(Clone, Copy)]
pub struct MarketOpts {
    pub duration_secs: i64,
    pub seed_bps: u16,
    pub bond: u64,
    pub liquidity: u64,
    pub exit_window_secs: i64,
    pub twap_window_secs: i64,
}

impl Default for MarketOpts {
    fn default() -> Self {
        MarketOpts {
            duration_secs: 7 * 24 * 3600,
            seed_bps: 6_000,
            bond: 100 * USDC,
            liquidity: 50 * USDC,
            exit_window_secs: 24 * 3600,
            twap_window_secs: 3600,
        }
    }
}

/// Program error code from a failed transaction, if it was a custom error.
pub fn custom_error(err: &FailedTransactionMetadata) -> Option<u32> {
    let text = format!("{:?}", err.err);
    let start = text.find("Custom(")? + "Custom(".len();
    let end = text[start..].find(')')? + start;
    text[start..end].parse().ok()
}

pub fn pinned_error(e: pinned_terms::errors::PinnedError) -> u32 {
    anchor_lang::error::ERROR_CODE_OFFSET + e as u32
}

pub fn meta(key: Pubkey, signer: bool, writable: bool) -> AccountMeta {
    if writable {
        AccountMeta::new(key, signer)
    } else {
        AccountMeta::new_readonly(key, signer)
    }
}

impl Env {
    /// The pool's YES price in millionths, computed here with the crate's math.
    pub fn pool_price(&self, k: &MarketKeys) -> u64 {
        let pm = self.pm(k);
        let l_eff = pm_amm::pm_math::l_effective(pm.l_zero_fixed(), pm.end_ts - pm.last_accrual_ts).unwrap();
        let p = pm_amm::pm_math::price_from_reserves(pm.reserve_yes_fixed(), pm.reserve_no_fixed(), l_eff).unwrap();
        (p * fixed::types::I80F48::from_num(PRICE_SCALE)).to_num::<u64>()
    }

    pub fn expect_err(&mut self, ixs: &[Instruction], payer: &Keypair, code: PinnedError) {
        let res = self.send(ixs, payer, &[]);
        let err = res.expect_err("expected the transaction to fail");
        assert_eq!(custom_error(&err), Some(pinned_error(code)), "logs: {:?}", err.meta.logs);
    }
}

/// sha256 over the clause set, as the web app computes it: each clause as a
/// 4-byte little-endian length then its bytes.
pub fn independent_hash(clauses: &[&str]) -> [u8; 32] {
    use sha2::{Digest, Sha256};
    let mut h = Sha256::new();
    for c in clauses {
        h.update((c.len() as u32).to_le_bytes());
        h.update(c.as_bytes());
    }
    h.finalize().into()
}

/// The signer's key as Anchor's `Pubkey` type.
pub trait Pk {
    fn pk(&self) -> Pubkey;
}
impl Pk for Keypair {
    fn pk(&self) -> Pubkey {
        self.pubkey()
    }
}
