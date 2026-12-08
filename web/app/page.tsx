// SC1 Start: the landing composition. The opening's notice, clause and 61.7¢
// figure are a labeled sample of the demo template; the wallet column is live.
import type { CSSProperties } from "react";
import { SiteHeader } from "@/components/SiteHeader";
import { StartPanel } from "@/components/StartPanel";
import { ClauseText, Icon, PinScale } from "@/components/ui";
import { JUDGE_AMENDED_CLAUSE, JUDGE_REASON } from "@/lib/template.ts";

const V1 = "Resolves YES if SOL trades above the threshold on Coinbase SOL-USD at any time before 00:00 UTC on 15 Dec 2026.";

export default function StartPage() {
  return (
    <>
      <SiteHeader chip={false} />
      <main id="main">
        <section className="container opening" aria-labelledby="tagline">
          <h1 className="vh" id="tagline">
            Change the rules, pay the exit.
          </h1>
          <div className="opening__main">
            <p className="poster-line opening__tag" aria-hidden="true">
              Change the rules,
            </p>
            <div className="opening__notice">
              <span className="label">Notice of change · Clause 1</span>
              <span className="change">
                <span className="stamp">v1</span>
                <Icon name="arrow" className="i--arrow" />
                <span className="vh"> to </span>
                <span className="stamp">v2</span>
              </span>
              <span className="tag">Demo template · sample</span>
            </div>
            <div className="opening__clause">
              <ol className="clauses">
                <li className="clause clause--changed">
                  <span className="clause__num">1</span>
                  <div className="clause__body">
                    <p>
                      <ClauseText text={JUDGE_AMENDED_CLAUSE} before={V1} draw />
                    </p>
                    <p className="clause__gloss">Reason: {JUDGE_REASON}</p>
                  </div>
                </li>
              </ol>
            </div>
          </div>

          <StartPanel />

          <figure className="poster-pin" style={{ "--pin": 61.7, "--market": 41 } as CSSProperties}>
            <div className="poster-pin__row">
              <p className="poster-line poster-pin__phrase" aria-hidden="true">
                pay the exit.
              </p>
              <p className="poster-pin__figure">
                <span className="fig fig--poster">
                  <span className="swatch">
                    61.7<span className="fig__unit">¢</span>
                  </span>
                </span>
              </p>
            </div>
            <PinScale
              bare
              pin={61.7}
              market={41}
              aria="Price scale from 0 to 100 cents: the price is pinned at 61.7 cents under v1; the market is at 41.0 cents; the creator’s bond pays the 20.7-cent difference on every share."
            />
            <figcaption className="poster-pin__caption">
              <p>
                A sample: bought at 62.1¢ under v1. The creator changed clause 1 and the market fell to 41.0¢. The pin keeps
                the price from before the change: <span className="hl">61.7¢ a share</span>, paid from the creator’s&nbsp;bond
                for 24&nbsp;hours.
              </p>
            </figcaption>
          </figure>
        </section>

        <section className="band" aria-labelledby="how-title">
          <div className="container section">
            <div className="how-head">
              <p className="label">How it works</p>
              <h2 className="section__title" id="how-title">
                How 16.1&nbsp;YES kept 61.7¢
              </h2>
              <p className="note">A worked example with sample figures, in chain time. Your own market shows its real ones.</p>
            </div>
            <ol className="how">
              <li className="how__item">
                <p className="how__when">
                  <span className="how__num">1</span>
                  <time className="how__time" dateTime="2026-12-06T14:01:52Z">
                    14:01:52
                  </time>
                </p>
                <h3 className="how__title">Buy, and your position is stamped with the rules it was bought under.</h3>
                <p className="how__text">Every position records its rules version, so the venue always knows which text you agreed to.</p>
                <div className="artifact">
                  <p className="label">Your position</p>
                  <table className="table">
                    <caption className="vh">Example position</caption>
                    <thead>
                      <tr>
                        <th scope="col">Rules</th>
                        <th scope="col">Side</th>
                        <th scope="col" className="r">Shares</th>
                        <th scope="col" className="r">Avg cost</th>
                        <th scope="col" className="r">Pin estimate</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td>
                          <span className="stamp">v1</span>
                        </td>
                        <td>YES</td>
                        <td className="r">16.1</td>
                        <td className="r">62.1¢</td>
                        <td className="r">61.5¢</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </li>
              <li className="how__item">
                <p className="how__when">
                  <span className="how__num">2</span>
                  <time className="how__time" dateTime="2026-12-06T14:02:40Z">
                    14:02:40
                  </time>
                </p>
                <h3 className="how__title">If the creator changes a clause, your price is pinned.</h3>
                <p className="how__text">
                  The pin is the pool’s time-weighted price from before the announcement, so a last-minute dump barely moves it.
                  The change opens an exit window.
                </p>
                <div className="artifact">
                  <p className="label">The change notice</p>
                  <PinScale
                    pin={61.7}
                    market={41}
                    label="Pinned 61.7¢"
                    aria="Pinned at 61.7 cents; the market is now at 41.0 cents; the bond pays the difference."
                  />
                </div>
              </li>
              <li className="how__item">
                <p className="how__when">
                  <span className="how__num">3</span>
                  <time className="how__time" dateTime="2026-12-06T14:03:20Z">
                    14:03:20
                  </time>
                </p>
                <h3 className="how__title">Exit at the pinned price, paid from the creator’s&nbsp;bond.</h3>
                <p className="how__text">
                  During the window, sell any part of an older-version position to the bond in one transaction: YES at the pin,
                  NO at one minus the pin.
                </p>
                <div className="artifact">
                  <p className="label">Your exit receipt</p>
                  <p className="lead">You exited 16.1&nbsp;YES at 61.7¢: 9.93&nbsp;mUSDC from the creator’s&nbsp;bond</p>
                  <dl className="terms terms--total">
                    <div>
                      <dt>Selling at market instead</dt>
                      <dd>about 6.40&nbsp;mUSDC</dd>
                    </div>
                    <div>
                      <dt>Kept by the pin</dt>
                      <dd>3.53&nbsp;mUSDC</dd>
                    </div>
                  </dl>
                </div>
              </li>
            </ol>
          </div>
        </section>

        <section className="container section split" aria-labelledby="why-title">
          <div className="panel">
            <h2 className="section__title" id="why-title">
              Markets get clarified after people have bet.
            </h2>
            <p className="section__lead">
              The holders are left with the new reading of a rule they never agreed to, and nothing in the market pays for the
              difference.
            </p>
          </div>
          <ol className="cites">
            <li className="cite">
              <span className="cite__num">[1]</span>
              <div className="cite__body">
                <p className="cite__claim">A Polymarket trader reports losing $500K when the MicroStrategy market’s rules changed late.</p>
                <p className="cite__source">
                  <a href="https://defirate.com/news/polymarket-trader-loses-500k-loss-after-rules-change-microstrategy-btc-market/">DeFi Rate</a>
                </p>
              </div>
            </li>
            <li className="cite">
              <span className="cite__num">[2]</span>
              <div className="cite__body">
                <p className="cite__claim">Kalshi faces a class action over a carve-out it paid at the last traded price.</p>
                <p className="cite__source">
                  <a href="https://decrypt.co/360293/kalshi-sued-refusing-pay-out-prediction-market-iran-leader-death">Decrypt</a>
                </p>
              </div>
            </li>
            <li className="cite">
              <span className="cite__num">[3]</span>
              <div className="cite__body">
                <p className="cite__claim">Polymarket’s clarifications leave holders with the new reading.</p>
                <p className="cite__source">
                  <a href="https://help.polymarket.com/en/articles/13364548-how-are-markets-clarified">
                    Polymarket Help Center: How are markets clarified?
                  </a>
                </p>
              </div>
            </li>
          </ol>
        </section>

        <section className="band" aria-labelledby="diff-title">
          <div className="container section split">
            <div className="panel">
              <h2 className="section__title" id="diff-title">
                The remedy is set in code before anyone buys.
              </h2>
              <p className="section__lead">
                Resolution work goes into oracles and courts. No one makes a change of meaning cost the creator money. Here it
                does, and the pm-AMM’s composability is the mechanism.
              </p>
            </div>
            <dl className="terms terms--doc">
              <div>
                <dt>Market authority</dt>
                <dd>
                  The pinned_terms program creates each pm-AMM market with its own address as the authority, so the market
                  resolves only through the program.
                </dd>
              </div>
              <div>
                <dt>Pin</dt>
                <dd>The pool’s time-weighted average price before the announcement, frozen when the change is announced.</dd>
              </div>
              <div>
                <dt>Coverage</dt>
                <dd>The bond covers every pinned share; a buy it couldn’t cover is refused, and the maximum is shown.</dd>
              </div>
              <div>
                <dt>Exit window</dt>
                <dd>24 hours on judge markets and 30 minutes on the showcase market, counted in chain time.</dd>
              </div>
              <div>
                <dt>Resolution</dt>
                <dd>
                  By the creator, only after any window closes, citing a clause of the text in force. The program records the
                  cited clause; it doesn’t judge the outcome.
                </dd>
              </div>
            </dl>
          </div>
        </section>
      </main>

      <footer className="container site-footer">
        <span className="wordmark">
          <svg className="wordmark__mark" aria-hidden="true" focusable="false">
            <use href="#i-mark" />
          </svg>
          Pinned Terms
        </span>
        <p>
          Built on the pm-AMM for Perps and Prediction Markets, a Solana Foundation hackathon. Devnet only: mUSDC is play money
          with no value. Judge markets are created by the Pinned Terms team’s wallet, and their market reaction is a team
          wallet’s trade.
        </p>
        <p className="links">
          <a href="https://predict-pm-amm.dev">pm-AMM</a>
        </p>
      </footer>
    </>
  );
}
