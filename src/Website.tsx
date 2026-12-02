import { Brand } from './Brand'

export default function Website() {
  return <div className="website">
    <header className="site-header">
      <a href="/" aria-label="GoodTake home"><Brand /></a>
      <nav aria-label="Main navigation"><a href="#workflow">How it works</a><a className="header-cta" href="/editor">Open GoodTake</a></nav>
    </header>

    <main>
      <section className="hero campaign-hero">
        <div className="hero-copy">
          <h1>Turn what you have into a <em>campaign.</em></h1>
          <p className="hero-description">Bring your notes, photos, interviews, and raw clips together. Set a goal, choose your channels, and plan what to post in one workspace.</p>
          <div className="hero-actions"><a className="primary hero-button" href="/editor">Open GoodTake <span aria-hidden="true">→</span></a></div>
        </div>
        <article className="campaign-preview" aria-label="Example campaign">
          <p className="eyebrow">Example campaign</p>
          <h2>Field notes from Shenzhen</h2>
          <p>Start conversations about a future China tour.</p>
          <ul>
            <li><span>LinkedIn</span><strong>Lessons from a company visit</strong></li>
            <li><span>Instagram</span><strong>Inside the tour in 30 seconds</strong></li>
            <li><span>Substack</span><strong>What changed my mind</strong></li>
          </ul>
        </article>
      </section>

      <section id="workflow" className="workflow">
        <h2>Plan a campaign in GoodTake</h2>
        <div className="workflow-grid">
          <article><h3>Set the direction</h3><p>Write a brief, set a campaign goal, and choose the channels that fit.</p></article>
          <article><h3>Collect the material</h3><p>Keep source notes, photos, audio, and video in the campaign. Open raw clips in the built-in reel editor when you need a cut.</p></article>
          <article><h3>Build the calendar</h3><p>Draft posts, attach finished reels, and choose dates. Use each destination to schedule your posts.</p></article>
        </div>
      </section>
    </main>
    <footer className="site-footer"><Brand /><div className="actions"><a href="/web-third-party.txt">Third-party notices</a><a href="https://github.com/nikiskene/goodtakes">GitHub ↗︎</a></div></footer>
  </div>
}
