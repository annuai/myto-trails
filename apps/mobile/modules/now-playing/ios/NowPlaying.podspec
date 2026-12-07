Pod::Spec.new do |s|
  s.name           = 'NowPlaying'
  s.version        = '1.0.0'
  s.summary        = 'Play, pause, next and previous for the music app'
  s.description    = 'Transport controls for the ride screen. iPhone cannot read what other apps play, so there is no title or cover.'
  s.license        = 'UNLICENSED'
  s.author         = 'Myto Moto'
  s.homepage       = 'https://myto.app'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.swift'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES', 'SWIFT_COMPILATION_MODE' => 'wholemodule' }
end
