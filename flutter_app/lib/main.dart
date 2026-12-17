import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

void main() => runApp(const FootballAgentApp());

const _background = Color(0xff111a17);
const _accent = Color(0xffc3f56a);

class FootballAgentApp extends StatelessWidget {
  const FootballAgentApp({super.key});

  @override
  Widget build(BuildContext context) => MaterialApp(
    title: 'Football Agent',
    debugShowCheckedModeBanner: false,
    theme: ThemeData(
      colorScheme: ColorScheme.fromSeed(
        seedColor: _accent,
        brightness: Brightness.dark,
      ),
      scaffoldBackgroundColor: _background,
    ),
    home: const _GameScreen(),
  );
}

class _GameScreen extends StatefulWidget {
  const _GameScreen();

  @override
  State<_GameScreen> createState() => _GameScreenState();
}

class _GameScreenState extends State<_GameScreen> {
  MethodChannel? _game;
  bool _loading = true;
  bool _loadFailed = false;
  bool _handlingBack = false;

  bool get _runsOnAndroid =>
      !kIsWeb && defaultTargetPlatform == TargetPlatform.android;

  Future<void> _attachGame(int id) async {
    final channel = MethodChannel('football_agent/game/$id');
    _game = channel;
    channel.setMethodCallHandler((call) async {
      if (!mounted) return;
      if (call.method == 'loadState') _applyLoadState(call.arguments);
    });
    try {
      final state = await channel.invokeMethod<String>('loadState');
      if (mounted && identical(_game, channel)) _applyLoadState(state);
    } on PlatformException {
      if (mounted) _applyLoadState('failed');
    } on MissingPluginException {
      if (mounted) _applyLoadState('failed');
    }
  }

  void _applyLoadState(Object? state) {
    if (state != 'loading' && state != 'ready' && state != 'failed') return;
    setState(() {
      _loading = state == 'loading';
      _loadFailed = state == 'failed';
    });
  }

  Future<void> _retry() async {
    try {
      await _game?.invokeMethod<void>('reload');
    } on PlatformException {
      if (mounted) _applyLoadState('failed');
    } on MissingPluginException {
      if (mounted) _applyLoadState('failed');
    }
  }

  Future<void> _back() async {
    if (_handlingBack) return;
    _handlingBack = true;
    try {
      if (await _game?.invokeMethod<bool>('goBack') == true) return;
      if (mounted) await SystemNavigator.pop();
    } on PlatformException {
      if (mounted) await SystemNavigator.pop();
    } on MissingPluginException {
      if (mounted) await SystemNavigator.pop();
    } finally {
      _handlingBack = false;
    }
  }

  @override
  void dispose() {
    _game?.setMethodCallHandler(null);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (!_runsOnAndroid) {
      return const Scaffold(
        body: SafeArea(
          child: Center(
            child: Padding(
              padding: EdgeInsets.all(24),
              child: Text(
                'Football Agent’ın bu Flutter paketi Android için hazırlandı.',
                textAlign: TextAlign.center,
              ),
            ),
          ),
        ),
      );
    }

    return PopScope<Object?>(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) _back();
      },
      child: Scaffold(
        body: SafeArea(
          child: Stack(
            fit: StackFit.expand,
            children: [
              AndroidView(
                viewType: 'football_agent/game',
                onPlatformViewCreated: _attachGame,
              ),
              if (_loading)
                const ColoredBox(
                  color: _background,
                  child: Center(
                    child: CircularProgressIndicator(
                      semanticsLabel: 'Football Agent yükleniyor',
                    ),
                  ),
                ),
              if (_loadFailed)
                ColoredBox(
                  color: _background,
                  child: Center(
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const Text('Oyun dosyaları açılamadı.'),
                        const SizedBox(height: 12),
                        FilledButton(
                          onPressed: _retry,
                          child: const Text('Tekrar dene'),
                        ),
                      ],
                    ),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}
