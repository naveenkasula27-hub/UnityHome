import type {ImgHTMLAttributes} from 'react';

const imageSizes: Record<string, [number, number]> = {
  'apartment': [1600, 900],
  'garden-villa': [1600, 900],
  'interior': [1600, 900],
  'neighborhood': [1600, 900],
  'villa': [1536, 1024],
};

type Props = ImgHTMLAttributes<HTMLImageElement> & {src: string};

export default function ResponsiveImage({src, sizes, loading = 'lazy', decoding = 'async', width, height, style, ...props}: Props) {
  const name = /^\/images\/([a-z-]+)\.jpg$/.exec(src)?.[1];
  const dimensions = name ? imageSizes[name] : undefined;
  if (!dimensions) return <img src={src} sizes={sizes} loading={loading} decoding={decoding} width={width} height={height} style={style} {...props}/>;
  const variants = [480, 800, 1200, dimensions[0]].filter((value, index, all) => value <= dimensions[0] && all.indexOf(value) === index);
  const sourceSet = variants.map(value => `/images/${name}-${value}.webp ${value}w`).join(', ');
  return <picture>
    <source type="image/webp" srcSet={sourceSet} sizes={sizes || '(max-width: 640px) 100vw, (max-width: 1100px) 50vw, 33vw'}/>
    <img src={src} loading={loading} decoding={decoding} width={width || dimensions[0]} height={height || dimensions[1]} style={style} {...props}/>
  </picture>;
}
