import { LoadingSpinner } from '@aiostreams/ui/loading-spinner';
import { tvLayout } from '@/lib/device';

/** A video from the click until its first frame: its picture, as YouTube's own app has it. */
export function Opening({
  name,
  about,
  picture,
  hidden = false,
}: {
  name: string;
  about: string;
  picture?: string;
  hidden?: boolean;
}) {
  if (hidden) return null;
  return (
    <div
      data-ui="tube-opening"
      className="fixed inset-0 overflow-hidden bg-black"
    >
      {picture && (
        <img
          src={picture}
          alt=""
          referrerPolicy="no-referrer"
          className="absolute inset-0 size-full object-cover opacity-40"
        />
      )}
      <div className="absolute inset-0 flex items-center justify-center">
        <LoadingSpinner containerClass="size-16 flex-none" iconClass="me-0" />
      </div>
      <div
        className={
          tvLayout()
            ? 'absolute inset-x-10 bottom-10'
            : 'absolute inset-x-5 bottom-6'
        }
      >
        <p className="line-clamp-2 max-w-3xl text-xl font-semibold">{name}</p>
        <p className="mt-1 truncate text-gray-300">{about}</p>
      </div>
    </div>
  );
}
