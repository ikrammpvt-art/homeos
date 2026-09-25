import React, { useEffect, useRef } from 'react';
import JsBarcode from 'jsbarcode';

interface BarcodeViewProps {
  value: string;
  width?: number;
  height?: number;
  displayValue?: boolean;
}

export const BarcodeView: React.FC<BarcodeViewProps> = ({
  value,
  width = 1.6,
  height = 42,
  displayValue = false,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    if (svgRef.current && value) {
      try {
        JsBarcode(svgRef.current, value, {
          format: 'CODE128',
          width,
          height,
          displayValue,
          margin: 0,
          background: 'transparent',
          lineColor: '#0f172a',
        });
      } catch (err) {
        console.warn('Barcode generation failed', err);
      }
    }
  }, [value, width, height, displayValue]);

  return (
    <div className="flex flex-col items-center justify-center p-1.5 bg-white rounded border border-slate-200 dark:border-slate-700 shadow-2xs">
      <svg ref={svgRef} className="max-w-full" />
      <span className="text-[10px] font-mono text-slate-700 font-semibold tracking-wider mt-0.5">{value}</span>
    </div>
  );
};
