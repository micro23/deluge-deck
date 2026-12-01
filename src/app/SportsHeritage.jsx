import React from 'react';
import { assetUrl } from './api.js';

export const championshipLabel = sport => ({ Baseball: 'WORLD SERIES', Basketball: 'NBA', Football: 'SUPER BOWL', Hockey: 'STANLEY CUP' })[sport];

function SportsTitles({ club }) {
  return <div className="sports-title-banner"><strong>{club.titles}</strong><small>{championshipLabel(club.sport)}<br />{club.titles === 1 ? 'CHAMPIONSHIP' : 'CHAMPIONSHIPS'}</small></div>;
}

function SportsVenue({ club }) {
  return <div className="sports-venue"><strong>{club.venue}</strong><span>OPENED {club.opened}<b className="sports-mobile-year"> · EST. {club.established}</b></span></div>;
}

export function SportsMastheadContent({ club, stadium }) {
  return <>
    <div className="sports-venue-art" aria-hidden="true">
      <img src={assetUrl(stadium)} alt="" />
    </div>
    <div className="sports-masthead-title">
      <div className="sports-name-lockup">
        <span>{club.city} · Est. {club.established}</span>
        <strong>{club.short}</strong>
      </div>
    </div>
    <div className="sports-facts"><SportsVenue club={club} /><SportsTitles club={club} /></div>
  </>;
}
