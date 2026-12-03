import { useParams, useNavigate } from "react-router";

export default function SessionCreated() {
    const { code } = useParams();


    const navigate = useNavigate();
    const link = `${window.location.origin}/session/${code}`;

    return (
        <div className="min-h-screen bg-neutral-950 flex flex-col items-center justify-center px-4">
            <div className="bg-neutral-900 border border-neutral-700 rounded-lg shadow-sm p-6 w-full max-w-sm text-center space-y-4">
                <h1 className="font-display text-3xl text-neutral-100">Session Created!</h1>
                <p className="text-neutral-400">Share this link with your players:</p>

                <div className="flex gap-2">
                <input
                    readOnly
                    value={link}
                    onClick={(e) => e.currentTarget.select()}
                    className="flex-1 min-w-0 border border-neutral-600 rounded-md px-3 py-2 text-neutral-300 text-sm bg-neutral-800 focus:outline-none"
                />
                <button
                    onClick={() => navigator.clipboard.writeText(link)}
                    className="bg-neutral-700 hover:bg-neutral-600 text-neutral-100 font-medium px-3 py-2 rounded-md cursor-pointer transition-colors"
                >
                    Copy
                </button>
                </div>

                <button
                onClick={() => navigate(`/session/${code}`)}
                className="w-full bg-blue-600 hover:bg-blue-500 text-white font-medium py-2 rounded-md cursor-pointer transition-colors"
                >
                Enter Session
                </button>
            </div>
        </div>
    );
}
