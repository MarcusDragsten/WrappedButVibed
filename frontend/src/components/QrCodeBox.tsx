import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

interface QrCodeBoxProps {
  url: string;
  size?: number;
  label: string;
}

export function QrCodeBox({ url, size = 200, label }: QrCodeBoxProps) {
  const [dataUrl, setDataUrl] = useState<string>('');

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(url, {
      width: size,
      margin: 2,
      color: { dark: '#0B0D0E', light: '#F5F7F5' },
    })
      .then((res) => {
        if (active) setDataUrl(res);
      })
      .catch(() => {
        if (active) setDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [url, size]);

  if (!dataUrl) {
    return (
      <div
        className="flex items-center justify-center rounded-xl bg-[#1D2226] text-sm text-[#B3BDB8]"
        style={{ width: size, height: size }}
      >
        Generating QR...
      </div>
    );
  }

  return (
    <div className="inline-block rounded-xl bg-[#F5F7F5] p-3">
      <img src={dataUrl} alt={label} width={size} height={size} className="block rounded" />
    </div>
  );
}
