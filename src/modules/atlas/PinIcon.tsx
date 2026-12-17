import React from 'react';
import {
  Anchor,
  Castle,
  Compass,
  Flag,
  Flame,
  Landmark,
  MapPin,
  Mountain,
  Skull,
  Sparkles,
  Star,
  Trees,
} from 'lucide-react';

export function PinIcon({
  name,
  className = 'h-4 w-4',
}: {
  name: string;
  className?: string;
}): React.JSX.Element {
  switch (name) {
    case 'city':
      return <Sparkles className={className} />;
    case 'castle':
      return <Castle className={className} />;
    case 'landmark':
      return <Landmark className={className} />;
    case 'mountain':
      return <Mountain className={className} />;
    case 'trees':
      return <Trees className={className} />;
    case 'anchor':
      return <Anchor className={className} />;
    case 'compass':
      return <Compass className={className} />;
    case 'flag':
      return <Flag className={className} />;
    case 'star':
      return <Star className={className} />;
    case 'flame':
      return <Flame className={className} />;
    case 'skull':
      return <Skull className={className} />;
    case 'pin':
    default:
      return <MapPin className={className} />;
  }
}
