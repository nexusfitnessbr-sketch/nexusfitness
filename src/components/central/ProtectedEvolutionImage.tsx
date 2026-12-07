import { ImageOff } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';

interface ProtectedEvolutionImageProps {
  src: string;
  alt: string;
  className?: string;
}

export function ProtectedEvolutionImage({
  src,
  alt,
  className = 'h-full w-full object-cover',
}: ProtectedEvolutionImageProps) {
  const { user, getIdToken } = useAuth();
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    let objectUrlToRevoke: string | null = null;

    if (!src) {
      setLoading(false);
      setFailed(true);
      return;
    }

    if (src.startsWith('https://') || src.startsWith('http://')) {
      setResolvedUrl(src);
      setLoading(false);
      setFailed(false);
      return;
    }

    const loadProtected = async () => {
      setLoading(true);
      setFailed(false);
      try {
        const token = await getIdToken();
        if (!token) {
          if (active) {
            setFailed(true);
            setLoading(false);
          }
          return;
        }
        const res = await fetch(src, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) {
          throw new Error('Falha ao carregar imagem protegida');
        }
        const blob = await res.blob();
        const objUrl = URL.createObjectURL(blob);
        objectUrlToRevoke = objUrl;
        if (active) {
          setResolvedUrl(objUrl);
          setLoading(false);
        } else {
          URL.revokeObjectURL(objUrl);
        }
      } catch {
        if (active) {
          setFailed(true);
          setLoading(false);
        }
      }
    };

    void loadProtected();

    return () => {
      active = false;
      if (objectUrlToRevoke) {
        URL.revokeObjectURL(objectUrlToRevoke);
      }
    };
  }, [getIdToken, src, user?.uid]);

  if (loading) {
    return (
      <div
        className={`${className} animate-pulse bg-slate-800/80 flex items-center justify-center`}
        aria-label="Carregando foto de evolução"
      />
    );
  }

  if (failed || !resolvedUrl) {
    return (
      <div
        className={`${className} bg-slate-900/90 flex flex-col items-center justify-center gap-1.5 text-slate-500 p-4 text-center`}
      >
        <ImageOff className="h-5 w-5" aria-hidden="true" />
        <span className="text-[11px]">Foto indisponível</span>
      </div>
    );
  }

  return (
    <img
      src={resolvedUrl}
      alt={alt}
      referrerPolicy="no-referrer"
      className={className}
    />
  );
}
