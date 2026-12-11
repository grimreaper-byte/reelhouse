// A picture from Reelhouse (e.g. /api/images/12/poster?v=…), over the current route and signed in: Reelhouse's
// pictures need the sign-in, so the request carries this TV's token. Sized with Reelhouse's w= parameter for the
// screen's pixels; the placeholder colour shows until it's there, or if it can't be.

import React, {useEffect, useState} from 'react';
import {Image, ImageResizeMode, ImageStyle, PixelRatio, StyleProp, View, ViewStyle} from 'react-native';
import {joinUrl} from '../../connection/addresses';
import {useConnection, useProfile} from '../../services';
import {sizedImagePath} from '../format';
import {Palette} from '../theme';

export interface RemoteImageProps {
  path: string | null | undefined;
  /** The width it shows at, in dp (the picture asked for is that many screen pixels wide). */
  width: number;
  style?: StyleProp<ViewStyle>;
  resizeMode?: ImageResizeMode;
  placeholder?: string;
  /** A picture that couldn't be loaded (not one that hasn't been tried: offline, there's no address yet). */
  onError?: () => void;
  children?: React.ReactNode;
}

export function RemoteImage({path, width, style, resizeMode = 'cover', placeholder = Palette.elevated2, onError, children}: RemoteImageProps) {
  const conn = useConnection();
  const profile = useProfile();
  const base = conn.route?.baseUrl ?? null;
  const token = profile?.token ?? null;
  const uri = path && base ? joinUrl(base, sizedImagePath(path, Math.round(width * PixelRatio.get()))) : null;
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [uri]);
  return (
    <View style={[{backgroundColor: placeholder, overflow: 'hidden'}, style]}>
      {uri && !failed ? (
        <Image
          source={{uri, headers: token ? {Authorization: `Bearer ${token}`} : undefined}}
          resizeMode={resizeMode}
          style={FILL}
          onError={() => {
            setFailed(true);
            onError?.();
          }}
        />
      ) : null}
      {children}
    </View>
  );
}

const FILL: StyleProp<ImageStyle> = {position: 'absolute', left: 0, top: 0, right: 0, bottom: 0};
