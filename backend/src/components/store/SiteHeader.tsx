'use client';

import { Camera, Heart, Search, ShoppingCart, User } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';

import { useAuth } from '@/components/providers/AuthProvider';
import { useCart } from '@/components/providers/CartProvider';
import { useWishlist } from '@/components/providers/WishlistProvider';

import { Avatar } from './Avatar';
import { BrandLogo } from './BrandLogo';

const navLinks = [
  { href: '/', label: 'Home' },
  { href: '/shop', label: 'Shop' },
  { href: '/buy-for-me', label: 'Buy for me' },
  { href: '/shop?featured=new', label: 'New in' },
  { href: '/shop?featured=sale', label: 'Sale' },
  { href: '/track', label: 'Track order' },
];

function MainNavigation() {
  const pathname = usePathname();
  const featured = useSearchParams().get('featured');

  return (
    <nav className="site-nav" aria-label="Main">
      {navLinks.map((link) => {
        const [path, query] = link.href.split('?');
        const linkFeatured = new URLSearchParams(query).get('featured');
        const active = pathname === path && (path !== '/shop' ||
          (linkFeatured ? featured === linkFeatured : featured !== 'new' && featured !== 'sale'));
        return (
          <Link key={link.href} href={link.href} aria-current={active ? 'page' : undefined}>
            {link.label}
          </Link>
        );
      })}
    </nav>
  );
}

export function SiteHeader() {
  const pathname = usePathname();
  const { user } = useAuth();
  const cart = useCart();
  const wishlist = useWishlist();

  return (
    <header className="site-header">
      <div className="container site-header__inner">
        <BrandLogo />

        <Suspense fallback={
          <nav className="site-nav" aria-label="Main">
            {navLinks.map((link) => <Link key={link.href} href={link.href}>{link.label}</Link>)}
          </nav>
        }>
          <MainNavigation />
        </Suspense>

        <form className="header-search" action="/shop" role="search">
          <Search size={18} aria-hidden="true" />
          <label htmlFor="site-search" className="visually-hidden">
            Search products
          </label>
          <input
            id="site-search"
            type="search"
            name="q"
            placeholder="Search GlobaCart..."
            autoComplete="off"
            maxLength={100}
          />
          <Link
            href="/visual-search"
            className="header-search__camera"
            aria-label="Search by photo"
            title="Search by photo"
            aria-current={pathname === '/visual-search' ? 'page' : undefined}
          >
            <Camera size={19} />
          </Link>
        </form>

        <Link href="/buy-for-me" className="header-buy-for-me" aria-current={pathname === '/buy-for-me' ? 'page' : undefined}>
          Buy for me
        </Link>

        <div className="header-actions">
          <Link href="/wishlist" className="icon-btn hide-mobile" aria-label="Wishlist">
            <Heart size={21} />
            {wishlist.hydrated && wishlist.items.length > 0 ? (
              <span className="count-badge">{wishlist.items.length}</span>
            ) : null}
          </Link>
          <Link href="/cart" className="icon-btn" aria-label={`Cart, ${cart.totalItems} items`}>
            <ShoppingCart size={21} />
            {cart.hydrated && cart.totalItems > 0 ? (
              <span className="count-badge">{cart.totalItems}</span>
            ) : null}
          </Link>
          <Link href="/account" className="icon-btn hide-mobile" aria-label="Account">
            {user ? <Avatar user={user} /> : <User size={21} />}
          </Link>
        </div>
      </div>
    </header>
  );
}
