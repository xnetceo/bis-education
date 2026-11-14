import React from 'react'
import { Check, ChevronRight } from 'lucide-react'

export default function ProfileCardMobile({ profile, isSelected, onClick, isLoading }) {
  return (
    <button
      type="button"
      onClick={() => !isLoading && onClick(profile.key)}
      disabled={isLoading}
      className={`relative group flex items-center gap-4 p-4 rounded-xl transition-all duration-300 cursor-pointer border-2 w-full text-left ${
        isSelected
          ? 'border-accent-primary bg-accent-primary/10 shadow-lg shadow-accent-primary/20'
          : 'border-border-primary bg-bg-card hover:border-accent-primary/50 hover:bg-accent-primary/5 hover:shadow-lg hover:shadow-accent-primary/10'
      } ${isLoading ? 'opacity-50 cursor-not-allowed' : ''}`}
    >
      <div className={`w-12 h-12 rounded-xl flex items-center justify-center flex-shrink-0 text-xl transition-transform duration-300 group-hover:scale-110 ${profile.bgColor}`}>
        {profile.icon({ className: 'w-6 h-6 text-accent-primary', strokeWidth: 2 })}
      </div>
      
      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-extrabold text-text-primary truncate">{profile.title}</h3>
          {isSelected && (
            <div className="w-5 h-5 rounded-full bg-accent-primary flex items-center justify-center flex-shrink-0">
              <Check className="w-3 h-3 text-white" />
            </div>
          )}
        </div>
        <p className="text-sm text-text-muted truncate">{profile.subtitle}</p>
        <p className="text-xs text-text-secondary line-clamp-1 mt-1">{profile.desc}</p>
      </div>
      
      <ChevronRight className={`w-5 h-5 text-text-muted transition-transform duration-300 ${isSelected ? 'text-accent-primary translate-x-1' : 'group-hover:translate-x-1 group-hover:text-accent-primary'}`} />
      
      <div className={`absolute inset-0 rounded-xl transition-opacity duration-300 ${isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'} bg-gradient-to-r from-accent-primary/10 to-accent-secondary/10`} />
    </button>
  )
}
