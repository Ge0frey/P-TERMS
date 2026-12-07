use anchor_lang::prelude::*;

use crate::errors::PinnedError;
use crate::state::{MAX_CLAUSES, MAX_CLAUSE_LEN, MAX_REASON_LEN};

/// sha256 over the clause set: each clause as a 4-byte little-endian byte
/// length followed by its UTF-8 bytes, in order. The web app computes the same
/// digest to show that what it displays is what the program stored.
pub fn clauses_hash(clauses: &[String]) -> [u8; 32] {
    let mut parts: Vec<Vec<u8>> = Vec::with_capacity(clauses.len());
    for c in clauses {
        let mut v = (c.len() as u32).to_le_bytes().to_vec();
        v.extend_from_slice(c.as_bytes());
        parts.push(v);
    }
    let refs: Vec<&[u8]> = parts.iter().map(|p| p.as_slice()).collect();
    solana_sha256_hasher::hashv(&refs).to_bytes()
}

/// sha256 of one clause's UTF-8 bytes, stored with a resolution.
pub fn clause_hash(clause: &str) -> [u8; 32] {
    solana_sha256_hasher::hash(clause.as_bytes()).to_bytes()
}

pub fn check_clause(text: &str) -> Result<()> {
    require!(
        !text.is_empty() && text.len() <= MAX_CLAUSE_LEN,
        PinnedError::InvalidClauseLength
    );
    Ok(())
}

pub fn check_clauses(clauses: &[String]) -> Result<()> {
    require!(
        !clauses.is_empty() && clauses.len() <= MAX_CLAUSES,
        PinnedError::InvalidClauseCount
    );
    for c in clauses {
        check_clause(c)?;
    }
    Ok(())
}

pub fn check_reason(reason: &str) -> Result<()> {
    require!(
        !reason.is_empty() && reason.len() <= MAX_REASON_LEN,
        PinnedError::InvalidReasonLength
    );
    Ok(())
}

/// The clause set after replacing clause `index`, or appending when `index`
/// equals the current count.
pub fn amend(prev: &[String], index: u8, text: &str) -> Result<Vec<String>> {
    check_clause(text)?;
    let i = index as usize;
    let mut next = prev.to_vec();
    if i < prev.len() {
        next[i] = text.to_string();
    } else if i == prev.len() && prev.len() < MAX_CLAUSES {
        next.push(text.to_string());
    } else {
        return err!(PinnedError::InvalidClauseIndex);
    }
    Ok(next)
}
