import { useEffect, useRef, useState } from 'react';
import { Link, Outlet, useLocation } from 'react-router';
import AccountArea from './AccountArea';

export default function SiteLayout() {
  const { pathname, search, hash } = useLocation();
  const browsing = pathname === '/';
  const [menuOpen, setMenuOpen] = useState(false);
  const [headerHidden, setHeaderHidden] = useState(false);
  const header = useRef<HTMLElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  useEffect(() => { setMenuOpen(false); }, [pathname]);

  useEffect(() => {
    setHeaderHidden(false);
    if (!browsing) return;
    let previousY = Math.max(0, window.scrollY);
    function onScroll() {
      const y = Math.max(0, window.scrollY);
      if (y <= (header.current?.offsetHeight ?? 0)) {
        setHeaderHidden(false);
      } else if (Math.abs(y - previousY) >= 4) {
        setHeaderHidden(y > previousY);
      } else {
        return;
      }
      previousY = y;
    }
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [browsing]);

  return (
    <>
      <a className="skip-link" href="#main" onClick={event => {
        if (!browsing) return;
        const main = document.getElementById('main');
        if (!main) return;
        event.preventDefault();
        main.focus();
      }}>Skip to content</a>
      <header ref={header} className={`site-header${browsing ? ' catalog-header' : ''}${browsing && headerHidden ? ' catalog-header-hidden' : ''}`}>
        <div className="container header-content" onKeyDown={event => {
          if (event.key === 'Escape' && menuOpen) { setMenuOpen(false); menuButton.current?.focus(); }
        }}>
          <Link className="brand" to="/" aria-label="Student Feedback home">
            <span className="brand-mark" aria-hidden="true">sdu</span>
            <span className="brand-text">Student Feedback<span>University project</span></span>
          </Link>
          <button className="account-button mobile-nav-toggle" ref={menuButton} aria-expanded={menuOpen}
            aria-controls="main-navigation" onClick={() => setMenuOpen(!menuOpen)}>Menu</button>
          <nav id="main-navigation" className={`main-navigation${menuOpen ? ' is-open' : ''}`} aria-label="Main navigation" onClick={() => setMenuOpen(false)}>
            <Link to={{ pathname: '/', search: browsing ? search : '', hash: '#teachers' }}
              aria-current={browsing && hash === '#teachers' ? 'page' : undefined}>Teachers</Link>
            <Link to={{ pathname: '/', search: browsing ? search : '', hash: '#courses' }}
              aria-current={browsing && hash === '#courses' ? 'page' : undefined}>Courses</Link>
          </nav>
          <AccountArea />
        </div>
      </header>
      <Outlet />
      <footer className="container site-footer">
        <p>AI Student Feedback System</p>
        <p>SDU University · Student MVP</p>
      </footer>
    </>
  );
}
